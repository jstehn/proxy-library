import { sql, type SQL } from "drizzle-orm";
import { cheapestPrice } from "@/shared/db";
import { type UserId } from "@/shared/kernel";
import { COLOR_COMBINATIONS, colorCombination, type ManaColor } from "@/shared/mtg";
import {
  isSetCode,
  parseColors,
  parseManaQuery,
  rarityName,
  type ComparableField,
  type Comparison,
  type SearchNode,
  type SearchTerm,
} from "@/shared/card-search";

// Turns a parsed search (./parse.ts) into SQL conditions on printings aliased "p" (design docs
// 14 and 15). Every value is a parameter: nothing typed is pasted into SQL. Server code only.

/**
 * What a search runs over. The same words mean slightly different things on each page:
 * `is:foil` is "comes in foil" in the store, "this copy is foil" in the collection, and "I own
 * a foil copy" in the deck builder.
 */
export type SearchContext = Readonly<{
  /** The player searching (for `own` and owned foils). */
  userId: UserId;
  /** The SQL that answers `is:foil` here: one of the FOIL_* helpers below. */
  foil: SQL;
  /**
   * A deck with "Use my real cards" on (design doc 16): `own` counts real copies too. `real`
   * always counts only real copies.
   */
  ownIncludesReal?: boolean;
  /**
   * The deck being built, if any (task 42): `free` counts the copies your *other* decks hold.
   * Without one, every deck you have counts.
   */
  deckId?: number;
}>;

/** Store: the printing is sold in foil or etched. */
/**
 * A card's stored feature array (the catalog's `card_features`, design doc 66): `role_tags`, and as
 * their recognizers arrive `theme_tags` and `bracket_flags`. By the printing's alias; empty until
 * the features pass has worked the card out.
 */
export function featureArray(
  column: "role_tags" | "theme_tags" | "leader_themes" | "bracket_flags",
  printing = "p",
): SQL {
  return sql`coalesce((select f.${sql.raw(column)} from card_features f where f.oracle_id = ${sql.raw(printing)}.oracle_id), '{}'::text[])`;
}

/** GIN-indexable membership check against `card_features` array columns. */
function hasFeature(
  column: "role_tags" | "theme_tags" | "bracket_flags",
  value: string,
  printing = "p",
): SQL {
  return sql`exists (select 1 from card_features f where f.oracle_id = ${sql.raw(printing)}.oracle_id and f.${sql.raw(column)} @> array[${value}]::text[])`;
}

/** What a card makes and uses, as `{ makes: Theme[], uses: Theme[] }` (card features, doc 66). */
export function signalIO(printing = "p"): SQL {
  return sql`coalesce((select f.features->'signalIO' from card_features f
    where f.oracle_id = ${sql.raw(printing)}.oracle_id), '{"makes": [], "uses": []}'::jsonb)`;
}

export const FOIL_IN_CATALOG = sql`p.finishes && array['foil', 'etched']::text[]`;

/** Collection: the copy in this row is foil or etched (`column` is its finish). */
export function foilCopy(column: SQL): SQL {
  return sql`${column} in ('foil', 'etched')`;
}

/**
 * Deck builder: the player owns a foil or etched copy of this printing (a real copy counts in a
 * deck that uses real cards, design doc 16).
 */
export function foilOwnedBy(userId: UserId, options: { includeReal?: boolean } = {}): SQL {
  const owns = (table: SQL) => sql`exists (select 1 from ${table} owned_foil
                      where owned_foil.user_id = ${userId}
                        and owned_foil.printing_id = p.id
                        and owned_foil.finish in ('foil', 'etched'))`;
  if (!options.includeReal) return owns(sql`collection_cards`);
  return sql`(${owns(sql`collection_cards`)} or ${owns(sql`real_cards`)})`;
}

/** SQL: how many copies of printing "p"'s card (any printing) the player has in `table`. */
function copiesOfCard(table: SQL, userId: UserId): SQL {
  return sql`(select coalesce(sum(owned.quantity), 0) from ${table} owned
               join printings owned_printing on owned_printing.id = owned.printing_id
              where owned.user_id = ${userId}
                and owned_printing.oracle_id = p.oracle_id)`;
}

/** SQL: the copies of printing "p"'s card that `own` counts in this context. */
function ownedCopiesOfCard(context: SearchContext): SQL {
  const game = copiesOfCard(sql`collection_cards`, context.userId);
  if (!context.ownIncludesReal) return game;
  return sql`(${game} + ${copiesOfCard(sql`real_cards`, context.userId)})`;
}

/**
 * SQL: how many copies of printing "p"'s card the player's decks hold, on any board but the
 * maybeboard (design doc 32), leaving out the deck being built (task 42). Ownership is shared, so these copies are owned but not free.
 */
function copiesInOtherDecks(context: SearchContext): SQL {
  const notThisDeck =
    context.deckId === undefined ? sql`true` : sql`used_deck.id <> ${context.deckId}`;
  return sql`(select coalesce(sum(used.quantity), 0) from deck_entries used
               join decks used_deck on used_deck.id = used.deck_id
              where used_deck.owner_id = ${context.userId}
                and used.oracle_id = p.oracle_id
                and used.board <> 'maybe'
                and ${notThisDeck})`;
}

/** The search as one SQL condition. */
export function searchCondition(node: SearchNode, context: SearchContext): SQL {
  switch (node.kind) {
    case "all":
      return sql`true`;
    case "not":
      return sql`not (${searchCondition(node.child, context)})`;
    case "and":
      return sql`(${sql.join(
        node.children.map((child) => searchCondition(child, context)),
        sql` and `,
      )})`;
    case "or":
      return sql`(${sql.join(
        node.children.map((child) => searchCondition(child, context)),
        sql` or `,
      )})`;
    case "term":
      return termCondition(node.term, context);
  }
}

/** `%text%` for ILIKE, with the text's own % and _ escaped so they match literally. */
function containing(text: string): string {
  return `%${text.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;
}

/** A text condition, negated for `!=`. */
function textTerm(condition: SQL, comparison: Comparison): SQL {
  return comparison === "!=" ? sql`not (${condition})` : condition;
}

const NUMERIC_OPERATORS: Readonly<Record<Comparison, string>> = {
  ":": "=",
  "=": "=",
  "!=": "<>",
  "<": "<",
  "<=": "<=",
  ">": ">",
  ">=": ">=",
};

/**
 * A pattern as Postgres reads it. People (and LLMs) write `\b` for a word boundary, as in
 * JavaScript; in Postgres it means a backspace, and its word boundary is `\y`. An escaped
 * backslash (`\\b`) stays as written.
 */
export function forPostgres(pattern: string): string {
  return pattern.replace(/\\(.)/g, (escape, character: string) =>
    character === "b" ? "\\y" : escape,
  );
}

/**
 * How a text column matches the term: a case-insensitive regular expression (`~*`) for
 * /patterns/, else "contains" (ILIKE). The pattern was checked by the parser (length, syntax).
 */
function textMatch(column: SQL, term: SearchTerm): SQL {
  return term.isPattern === true
    ? sql`${column} ~* ${forPostgres(term.value)}`
    : sql`${column} ilike ${containing(term.value)}`;
}

function termCondition(term: SearchTerm, context: SearchContext): SQL {
  const { comparison, value } = term;
  if (term.compareTo !== undefined) return fieldComparison(term.field, comparison, term.compareTo);
  switch (term.field) {
    case "name":
      return textTerm(
        comparison === "=" && term.isPattern !== true
          ? sql`lower(p.name) = lower(${value})`
          : textMatch(sql`p.name`, term),
        comparison,
      );
    case "oracle":
      return textTerm(oracleCondition(term, { withReminders: false }), comparison);
    case "fullOracle":
      return textTerm(oracleCondition(term, { withReminders: true }), comparison);
    case "tag":
      return textTerm(hasFeature("role_tags", value.toLowerCase()), comparison);
    case "theme":
      return textTerm(hasFeature("theme_tags", value.toLowerCase()), comparison);
    case "banned":
    case "restricted":
      return textTerm(sql`p.legalities->>${value.toLowerCase()} = ${term.field}`, comparison);
    case "type":
      return textTerm(textMatch(sql`p.type_line`, term), comparison);
    case "artist":
      return textTerm(textMatch(sql`coalesce(p.artist, '')`, term), comparison);
    case "keyword":
      return textTerm(
        sql`exists (select 1 from unnest(p.keywords) keyword where lower(keyword) = lower(${value}))`,
        comparison,
      );
    case "loyalty":
    case "defense":
      return faceNumber(term.field, comparison, value);
    case "powTou":
      return powTouCondition(comparison, value);
    case "devotion":
      return devotionCondition(comparison, value);
    case "number":
      return comparison === ":" || comparison === "=" || comparison === "!="
        ? textTerm(sql`lower(p.collector_number) = lower(${value})`, comparison)
        : sql`nullif(regexp_replace(p.collector_number, '[^0-9]', '', 'g'), '')::int ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "produces":
      return producesCondition(comparison, value);
    case "usd":
      // The cheapest current market price among the printing's finishes, in dollars.
      return sql`${cheapestPrice("p.id")}
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Math.round(Number(value) * 100)}`;
    case "edhrec":
      return sql`(p.edhrec_rank is not null and p.edhrec_rank ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)})`;
    case "prints":
      return sql`(select count(*) from printings other where other.oracle_id = p.oracle_id)
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "sets":
      return sql`(select count(distinct other.set_code) from printings other where other.oracle_id = p.oracle_id)
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "illustrations":
      return sql`(select count(distinct other.illustration_id) from printings other
                   where other.oracle_id = p.oracle_id and other.illustration_id is not null)
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "in": {
      const lower = value.toLowerCase();
      if (lower === "foil" || lower === "nonfoil" || lower === "etched") {
        return textTerm(sql`${lower} = any(p.finishes)`, comparison);
      }
      return textTerm(
        sql`exists (select 1 from printings other
                     where other.oracle_id = p.oracle_id and other.set_code = ${value.toUpperCase()})`,
        comparison,
      );
    }
    case "year":
      if (isSetCode(value)) {
        return sql`left((select release_date from card_sets where code = p.set_code), 4)::int
                    ${sql.raw(NUMERIC_OPERATORS[comparison])}
                    left((select release_date from card_sets where code = ${value.toUpperCase()}), 4)::int`;
      }
      return sql`left((select release_date from card_sets where code = p.set_code), 4)::int
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "date":
      if (isSetCode(value)) {
        return sql`(select release_date from card_sets where code = p.set_code)
                    ${sql.raw(NUMERIC_OPERATORS[comparison])}
                    (select release_date from card_sets where code = ${value.toUpperCase()})`;
      }
      // Dates are "YYYY-MM-DD" text, so a shorter value compares by its prefix.
      return sql`left((select release_date from card_sets where code = p.set_code), ${value.length})
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${value}`;
    case "border":
      return textTerm(sql`p.border_color = ${value.toLowerCase()}`, comparison);
    case "frame": {
      const frame = value.toLowerCase();
      return textTerm(
        sql`(p.frame_version = ${frame} or ${frame} = any(p.frame_effects))`,
        comparison,
      );
    }
    case "layout":
      return textTerm(sql`lower(p.layout) = ${value.toLowerCase()}`, comparison);
    case "setType":
      return textTerm(
        sql`(select lower(type) from card_sets where code = p.set_code) = ${value.toLowerCase()}`,
        comparison,
      );
    case "flavor":
      return textTerm(textMatch(sql`coalesce(p.flavor_text, '')`, term), comparison);
    case "watermark":
      return textTerm(sql`lower(coalesce(p.watermark, '')) = ${value.toLowerCase()}`, comparison);
    case "stamp":
      return textTerm(
        sql`lower(coalesce(p.security_stamp, '')) = ${value.toLowerCase()}`,
        comparison,
      );
    case "own":
      return sql`${ownedCopiesOfCard(context)} ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "free":
      return sql`greatest(${ownedCopiesOfCard(context)} - ${copiesInOtherDecks(context)}, 0)
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "real":
      return sql`${copiesOfCard(sql`real_cards`, context.userId)}
                  ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "color":
      // Scryfall's default for colors is "at least these" (c:rw), and exact for counts (c:2).
      return colorCondition(sql`p.colors`, comparison, value, "color");
    case "identity":
      // …and for identity, "within / at most" (id:rw, id:2).
      return colorCondition(sql`p.color_identity`, comparison, value, "identity");
    case "manaValue":
      if (/^(even|odd)$/i.test(value)) {
        const remainder = value.toLowerCase() === "even" ? 0 : 1;
        return textTerm(sql`(p.mana_value::int % 2) = ${remainder}`, comparison);
      }
      return sql`p.mana_value ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
    case "power":
    case "toughness":
      return faceNumber(term.field, comparison, value);
    case "mana":
      return manaCondition(comparison, value);
    case "rarity":
      return rarityCondition(comparison, rarityName(value) ?? value);
    case "set":
      return textTerm(sql`p.set_code = ${value.toUpperCase()}`, comparison);
    case "format":
      return textTerm(
        sql`p.legalities->>${value.toLowerCase()} in ('legal', 'restricted')`,
        comparison,
      );
    case "is":
      return textTerm(isCondition(value.toLowerCase(), context), comparison);
  }
}

/** Colors (or identity) compared with a set of colors or a count, as Scryfall does. */
function colorCondition(
  column: SQL,
  comparison: Comparison,
  value: string,
  kind: "color" | "identity",
): SQL {
  const parsed = parseColors(value);
  if (parsed === null) return sql`false`; // the parser already refuses these
  if (parsed.kind === "multicolored") {
    return comparison === "!=" ? sql`cardinality(${column}) <= 1` : sql`cardinality(${column}) > 1`;
  }
  if (parsed.kind === "colorless") {
    return comparison === "!=" ? sql`cardinality(${column}) > 0` : sql`cardinality(${column}) = 0`;
  }
  if (parsed.kind === "count") {
    const effective = comparison === ":" ? (kind === "identity" ? "<=" : "=") : comparison;
    return sql`cardinality(${column}) ${sql.raw(NUMERIC_OPERATORS[effective])} ${parsed.count}`;
  }
  const effective = comparison === ":" ? (kind === "identity" ? "<=" : ">=") : comparison;
  return colorSetCondition(column, effective, parsed.colors);
}

/** Compares a text[] color column against a set of color codes with =, !=, <=, >=, <, >. */
function colorSetCondition(
  column: SQL,
  comparison: Comparison,
  colorsList: readonly string[],
): SQL {
  const colors = sql`array[${sql.join(
    colorsList.map((color) => sql`${color}`),
    sql`, `,
  )}]::text[]`;
  const atLeast = sql`${column} @> ${colors}`;
  const within = sql`${column} <@ ${colors}`;
  switch (comparison) {
    case ":":
    case ">=":
      return atLeast;
    case "<=":
      return within;
    case "=":
      return sql`(${atLeast} and ${within})`;
    case "!=":
      return sql`not (${atLeast} and ${within})`;
    case "<":
      return sql`(${within} and not ${atLeast})`;
    case ">":
      return sql`(${atLeast} and not ${within})`;
  }
}

/** `produces:wu`, `produces=wu`, `produces<=wu`, `produces>=2`. */
function producesCondition(comparison: Comparison, value: string): SQL {
  if (/^\d+$/.test(value)) {
    return sql`cardinality(p.produced_mana) ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
  }
  const effective = comparison === ":" ? ">=" : comparison;
  return colorSetCondition(sql`p.produced_mana`, effective, [...new Set(value.toUpperCase())]);
}

/** Generic mana integer sum from `p.mana_cost` (`{2}{G}` → 2, `{G}` → 0). */
const CARD_GENERIC_MANA = sql`coalesce((select sum((match[1])::int) from regexp_matches(coalesce(p.mana_cost, ''), '\\{([0-9]+)\\}', 'g') match), 0)`;

/** Total count of non-generic `{...}` symbols in `p.mana_cost`. */
const CARD_NON_GENERIC_SYMBOL_COUNT = sql`(
  char_length(regexp_replace(coalesce(p.mana_cost, ''), '\\{[0-9]+\\}', '', 'g'))
  - char_length(replace(regexp_replace(coalesce(p.mana_cost, ''), '\\{[0-9]+\\}', '', 'g'), '{', ''))
)`;

function manaSymbolCount(symbol: string): SQL {
  return sql`(char_length(coalesce(p.mana_cost, '')) - char_length(replace(coalesce(p.mana_cost, ''), ${symbol}, ''))) / ${symbol.length}`;
}

/**
 * Mana cost comparison (`m:{G}{G}`, `m=2g`, `m<=2gg`, `m>1g`, `m:10g`): compares generic mana
 * numerically and non-generic symbols as a multiset.
 */
function manaCondition(comparison: Comparison, value: string): SQL {
  const parsed = parseManaQuery(value);
  if (parsed.isEmpty) return sql`false`;
  const entries = [...parsed.symbols.entries()];
  const totalQueriedSymbols = entries.reduce((sum, [, count]) => sum + count, 0);

  const supersetParts: SQL[] = [sql`p.mana_cost is not null`];
  if (parsed.generic !== null) supersetParts.push(sql`${CARD_GENERIC_MANA} >= ${parsed.generic}`);
  for (const [symbol, count] of entries) {
    supersetParts.push(sql`${manaSymbolCount(symbol)} >= ${count}`);
  }
  const superset = sql`(${sql.join(supersetParts, sql` and `)})`;

  const exactParts: SQL[] = [
    sql`p.mana_cost is not null`,
    sql`${CARD_GENERIC_MANA} = ${parsed.generic ?? 0}`,
    sql`${CARD_NON_GENERIC_SYMBOL_COUNT} = ${totalQueriedSymbols}`,
  ];
  for (const [symbol, count] of entries) {
    exactParts.push(sql`${manaSymbolCount(symbol)} = ${count}`);
  }
  const exact = sql`(${sql.join(exactParts, sql` and `)})`;

  const subsetParts: SQL[] = [
    sql`p.mana_cost is not null`,
    sql`${CARD_GENERIC_MANA} <= ${parsed.generic ?? 0}`,
  ];
  for (const [symbol, count] of entries) {
    subsetParts.push(sql`${manaSymbolCount(symbol)} <= ${count}`);
  }
  const matchedSymbolSum =
    entries.length === 0
      ? sql`0`
      : sql`(${sql.join(
          entries.map(([symbol]) => manaSymbolCount(symbol)),
          sql` + `,
        )})`;
  subsetParts.push(sql`${CARD_NON_GENERIC_SYMBOL_COUNT} = ${matchedSymbolSum}`);
  const subset = sql`(${sql.join(subsetParts, sql` and `)})`;

  switch (comparison) {
    case ":":
    case ">=":
      return superset;
    case "=":
      return exact;
    case "!=":
      return sql`not ${exact}`;
    case ">":
      return sql`(${superset} and not ${exact})`;
    case "<=":
      return subset;
    case "<":
      return sql`(${subset} and not ${exact})`;
  }
}

/** `dev:ggg`, `dev>=3`, `dev=wu`: colored mana pips in `p.mana_cost` (hybrid pips count as 1). */
function devotionCondition(comparison: Comparison, value: string): SQL {
  if (/^\d+$/.test(value)) {
    const pipCount = sql`(select count(*) from regexp_matches(coalesce(p.mana_cost, ''), '\\{[^}]*[WUBRG][^}]*\\}', 'g'))`;
    return sql`${pipCount} ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)}`;
  }
  const uniqueColors = [...new Set(value.toUpperCase())].join("");
  const pattern = `\\{[^}]*[${uniqueColors}][^}]*\\}`;
  const effective = comparison === ":" ? ">=" : comparison;
  const pipCount = sql`(select count(*) from regexp_matches(coalesce(p.mana_cost, ''), ${pattern}, 'g'))`;
  return sql`${pipCount} ${sql.raw(NUMERIC_OPERATORS[effective])} ${value.length}`;
}

const RARITY_ORDER = sql`array['common', 'uncommon', 'rare', 'mythic']`;

function rarityCondition(comparison: Comparison, rarity: string): SQL {
  if (comparison === ":" || comparison === "=") return sql`p.rarity = ${rarity}`;
  if (comparison === "!=") return sql`p.rarity <> ${rarity}`;
  return sql`array_position(${RARITY_ORDER}, p.rarity) ${sql.raw(NUMERIC_OPERATORS[comparison])} array_position(${RARITY_ORDER}, ${rarity}::text)`;
}

const NUMERIC_STAT = String.raw`^-?[0-9]+(\.[0-9]+)?$`;

/** A number printed on a card face (power, toughness, loyalty, defense), compared (also `*`). */
function faceNumber(key: string, comparison: Comparison, value: string): SQL {
  if (value === "*") {
    return textTerm(
      sql`exists (select 1 from jsonb_array_elements(p.faces) face where coalesce(face->>${key}, '') like '%*%')`,
      comparison,
    );
  }
  return sql`exists (select 1 from jsonb_array_elements(p.faces) face
                      where face->>${key} ~ ${NUMERIC_STAT}
                        and (face->>${key})::numeric ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)})`;
}

/** `pt>=8`: sum of numeric power and toughness on the same face. */
function powTouCondition(comparison: Comparison, value: string): SQL {
  return sql`exists (select 1 from jsonb_array_elements(p.faces) face
                      where face->>'power' ~ ${NUMERIC_STAT}
                        and face->>'toughness' ~ ${NUMERIC_STAT}
                        and ((face->>'power')::numeric + (face->>'toughness')::numeric)
                            ${sql.raw(NUMERIC_OPERATORS[comparison])} ${Number(value)})`;
}

/** Reminder text: anything in parentheses. */
const REMINDER = String.raw`\([^)]*\)`;

/** A face's rules text, with or without reminder text. */
function faceText(withReminders: boolean): SQL {
  return withReminders
    ? sql`(face->>'text')`
    : sql`regexp_replace(face->>'text', ${REMINDER}, '', 'g')`;
}

/** Characters that mean something in a regular expression. */
const REGEX_SPECIALS = String.raw`([.^$*+?()\[\]{}|\\])`;

/** SQL: a text column with its regular-expression characters escaped. */
function escapedForPattern(text: SQL): SQL {
  return sql`regexp_replace(${text}, ${REGEX_SPECIALS}, ${String.raw`\\\1`}, 'g')`;
}

/** The same escaping in TypeScript, for plain words that become a pattern because of `~`. */
function escapeForPattern(text: string): string {
  return text.replace(/[.^$*+?()[\]{}|\\]/g, (character) => `\\${character}`);
}

/** How cards refer to themselves since late 2024 ("this creature"), besides their name. */
const SELF_WORDS = String.raw`this (creature|artifact|enchantment|land|planeswalker|battle|card|spell|permanent|token|vehicle|equipment|aura|saga|class|siege|room)`;

/**
 * Rules text matching a term (`o:` without reminder text, `fo:` with). A `~` stands for the
 * card's own name: the face's full name, its short name ("Jolene" for "Jolene, the Plunder
 * Queen"), or "this creature" and the like.
 */
function oracleCondition(term: SearchTerm, options: { withReminders: boolean }): SQL {
  const text = faceText(options.withReminders);
  if (!term.value.includes("~")) {
    const perFace = sql`exists (select 1 from jsonb_array_elements(p.faces) face
                        where ${textMatch(text, term)})`;
    // Plain substring queries narrow candidates through the GIN trigram index on
    // `printing_faces_text(p.faces)` first; every per-face match is guaranteed to match the
    // joined face text, so the exact per-face check only runs on a tiny candidate set.
    if (term.isPattern !== true && term.value.length >= 3) {
      return sql`(public.printing_faces_text(p.faces) ilike ${containing(term.value)} and ${perFace})`;
    }
    return perFace;
  }
  const source = term.isPattern === true ? forPostgres(term.value) : escapeForPattern(term.value);
  const faceName = sql`coalesce(face->>'name', p.name)`;
  const self = sql`'(' || ${escapedForPattern(faceName)} || '|'
                       || ${escapedForPattern(sql`split_part(${faceName}, ',', 1)`)} || '|'
                       || ${SELF_WORDS} || ')'`;
  return sql`exists (select 1 from jsonb_array_elements(p.faces) face
                      where ${text} ~* replace(${source}, '~', ${self}))`;
}

/** SQL for one number on the card: a face's (power, …), power+toughness, or the mana value. */
function cardNumber(field: ComparableField): SQL {
  if (field === "manaValue") return sql`p.mana_value`;
  if (field === "powTou") {
    return sql`((face->>'power')::numeric + (face->>'toughness')::numeric)`;
  }
  return sql`(face->>${field})::numeric`;
}

/** `pow>tou`, `pt>mv`: two numbers on the same face compared (faces without both don't match). */
function fieldComparison(
  field: SearchTerm["field"],
  comparison: Comparison,
  other: ComparableField,
): SQL {
  const left = field as ComparableField; // the parser only allows comparable fields here
  const needed = new Set<string>();
  for (const side of [left, other]) {
    if (side === "powTou") {
      needed.add("power");
      needed.add("toughness");
    } else if (side !== "manaValue") {
      needed.add(side);
    }
  }
  const guards = [...needed].map((key) => sql`face->>${key} ~ ${NUMERIC_STAT}`);
  return sql`exists (select 1 from jsonb_array_elements(p.faces) face
                      where ${sql.join(guards, sql` and `)}
                        and ${cardNumber(left)} ${sql.raw(NUMERIC_OPERATORS[comparison])} ${cardNumber(other)})`;
}

/** Every rules text on the card without reminder text, one face per line. */
const PLAIN_RULES_TEXT = sql`coalesce((select string_agg(regexp_replace(face->>'text', ${REMINDER}, '', 'g'), ${"\n"})
                                          from jsonb_array_elements(p.faces) face), '')`;

const LAND_CYCLE_ALIASES: Readonly<Record<string, string>> = {
  crowdland: "bondland",
  canopyland: "horizonland",
  battleland: "tangoland",
  snarl: "shadowland",
  karoo: "bounceland",
  bicycleland: "cycleland",
  creatureland: "manland",
};

/**
 * The land cycles (design docs 28 and 71): `basic` from the type line, `tapland` from
 * `entersTapped`, and the rest from `land_cycles` stored by the land-cycles recognizer.
 */
function landCycle(value: string): SQL {
  if (value === "basic") return sql`(${hasType("Land")} and ${hasType("Basic")})`;
  if (value === "tapland") {
    return sql`(${hasType("Land")}
                and exists (select 1 from card_features f
                             where f.oracle_id = p.oracle_id
                               and f.features->>'entersTapped' = 'always'))`;
  }
  const canonical = LAND_CYCLE_ALIASES[value] ?? value;
  return sql`exists (select 1 from card_features f
                      where f.oracle_id = p.oracle_id and f.land_cycles @> array[${canonical}]::text[])`;
}

/** Creatures whose only rules text is keyword abilities (`Flying`, `Ward {2}`, …). */
const FRENCH_VANILLA = sql`(${hasType("Creature")}
  and btrim(${PLAIN_RULES_TEXT}) <> ''
  and not exists (
    select 1 from regexp_split_to_table(lower(${PLAIN_RULES_TEXT}), '[\n,]') part
     where btrim(part) <> ''
       and not exists (select 1 from unnest(p.keywords) keyword
                        where btrim(part) = lower(keyword) or btrim(part) like lower(keyword) || ' %')))`;

/** Whether the type line has this word (whole words: "Creature", not "Creatures"). */
function hasType(word: string): SQL {
  return sql`p.type_line ~ ${`\\m${word}\\M`}`;
}

/** Every rules text on the card, joined (empty for vanilla cards). */
const RULES_TEXT = sql`coalesce((select string_agg(face->>'text', '') from jsonb_array_elements(p.faces) face), '')`;

/** SQL: another printing of this card was released strictly earlier than this printing's set. */
const HAS_EARLIER_PRINTING = sql`exists (
  select 1 from printings earlier
  join card_sets earlier_set on earlier_set.code = earlier.set_code
  where earlier.oracle_id = p.oracle_id
    and earlier_set.release_date < (select release_date from card_sets where code = p.set_code)
)`;

function isCondition(value: string, context: SearchContext): SQL {
  switch (value) {
    case "foil":
      return context.foil;
    case "nonfoil":
      return sql`'nonfoil' = any(p.finishes)`;
    case "etched":
      return sql`'etched' = any(p.finishes)`;
    // Layouts. "dfc" is any card with a back face of its own.
    case "dfc":
    case "doublefaced":
    case "doublesided":
      return sql`p.layout in ('transform', 'modal_dfc', 'meld', 'reversible_card')`;
    case "transform":
    case "split":
    case "adventure":
    case "flip":
    case "meld":
    case "saga":
    case "class":
    case "leveler":
      return sql`p.layout = ${value}`;
    case "mdfc":
      return sql`p.layout = 'modal_dfc'`;
    case "reversible":
      return sql`p.layout = 'reversible_card'`;
    case "room":
      return hasType("Room");
    case "case":
      return hasType("Case");
    case "battle":
      return hasType("Battle");
    case "aftermath":
      return sql`'Aftermath' = any(p.keywords)`;
    case "prototype":
      return sql`'Prototype' = any(p.keywords)`;
    case "mutate":
      return sql`'Mutate' = any(p.keywords)`;
    // Treatments.
    case "showcase":
    case "extendedart":
    case "inverted":
    case "nyxtouched":
    case "tombstone":
    case "colorshifted":
      return sql`${value} = any(p.frame_effects)`;
    case "fullart":
    case "full":
      return sql`p.is_full_art`;
    case "borderless":
      return sql`p.border_color = 'borderless'`;
    case "serialized":
    case "boosterfun":
      return sql`${value} = any(p.promo_types)`;
    case "ub":
    case "universesbeyond":
      return sql`'universesbeyond' = any(p.promo_types)`;
    case "promo":
      return sql`(cardinality(p.promo_types) > 0 and not p.promo_types <@ array['boosterfun', 'universesbeyond']::text[])`;
    case "textless":
      return sql`p.is_textless`;
    case "spotlight":
      return sql`p.is_story_spotlight`;
    case "booster":
      return sql`p.is_booster`;
    // Frame eras.
    case "old":
      return sql`p.frame_version in ('1993', '1997')`;
    case "new":
    case "modern":
      return sql`p.frame_version in ('2003', '2015')`;
    case "future":
      return sql`p.frame_version = 'future'`;
    // Kinds of card.
    case "permanent":
      return sql`not (${hasType("Instant")} or ${hasType("Sorcery")})`;
    case "spell":
      return sql`not ${hasType("Land")}`;
    case "legendary":
      return hasType("Legendary");
    case "historic":
      return sql`(${hasType("Legendary")} or ${hasType("Artifact")} or ${hasType("Saga")})`;
    case "vanilla":
      return sql`(${hasType("Creature")} and ${RULES_TEXT} = '')`;
    case "bear":
      return sql`(${hasType("Creature")} and p.mana_value = 2
                  and exists (select 1 from jsonb_array_elements(p.faces) face
                               where face->>'power' = '2' and face->>'toughness' = '2'))`;
    case "commander":
      return commanderCondition();
    case "brawler":
      return sql`((${hasType("Legendary")} and (${hasType("Creature")} or ${hasType("Planeswalker")}))
                  or ${commanderCondition()})`;
    case "companion":
      return sql`'Companion' = any(p.keywords)`;
    case "partner":
      return sql`p.keywords && array['Partner', 'Partner with', 'Friends forever', 'Choose a Background', 'Doctor''s companion']::text[]`;
    case "etb":
      return sql`exists (select 1 from card_features f
                          where f.oracle_id = p.oracle_id
                            and f.features->'signals' @> '[{"name": "enters trigger"}]'::jsonb)`;
    case "reprint":
      return HAS_EARLIER_PRINTING;
    case "firstprint":
      return sql`not ${HAS_EARLIER_PRINTING}`;
    case "reserved":
      return sql`p.is_reserved`;
    case "funny":
      return sql`(p.border_color = 'silver' or p.security_stamp = 'acorn')`;
    case "acorn":
      return sql`p.security_stamp = 'acorn'`;
    case "frenchvanilla":
      return FRENCH_VANILLA;
    case "modal":
      return sql`${PLAIN_RULES_TEXT} ~* ${String.raw`\mchoose [a-z ]+ ?—`}`;
    case "party":
      return sql`(${hasType("Creature")} and p.type_line ~ '\\m(Cleric|Rogue|Warrior|Wizard)\\M')`;
    case "outlaw":
      return sql`(${hasType("Creature")} and p.type_line ~ '\\m(Assassin|Mercenary|Pirate|Rogue|Warlock)\\M')`;
    case "hybrid":
      return sql`coalesce(p.mana_cost, '') ~ ${String.raw`\{[WUBRGC2]/[WUBRG](/P)?\}`}`;
    case "phyrexian":
      return sql`coalesce(p.mana_cost, '') ~ ${String.raw`/P\}`}`;
    // Commander brackets (design doc 31).
    case "gamechanger":
    case "gc":
      return sql`p.is_game_changer`;
    case "fastmana":
      return hasFeature("bracket_flags", "fastMana");
    case "landdenial":
      return hasFeature("bracket_flags", "landDenial");
    case "extraturn":
      return hasFeature("bracket_flags", "extraTurn");
    default:
      return landCycle(value); // the parser refuses other values
  }
}

// is:commander mirrors canBeCommander in decks/core/domain/rules.ts (test both when changing either).
function commanderCondition(): SQL {
  return sql`(
    (p.type_line ~ '\\mLegendary\\M' and p.type_line ~ '\\mCreature\\M')
    or (p.type_line ~ '\\mLegendary\\M' and p.type_line ~ '\\m(Vehicle|Spacecraft)\\M'
        and exists (select 1 from jsonb_array_elements(p.faces) face
                     where face->>'power' is not null and face->>'toughness' is not null))
    or exists (select 1 from jsonb_array_elements(p.faces) face
                where face->>'text' ~* 'can be your commander')
  )`;
}

/** SQL: printing "p" has exactly these colors. */
function hasExactly(colors: readonly ManaColor[]): SQL {
  const array = sql.join(
    colors.map((color) => sql`${color}`),
    sql`, `,
  );
  return sql`(cardinality(p.colors) = ${colors.length} and p.colors @> array[${array}]::text[])`;
}

/** SQL: a multicolored printing's combination, as `pick` gives it (its position or its label). */
function combinationOf(pick: (index: number, label: string) => SQL): SQL {
  const whens = COLOR_COMBINATIONS.map(
    (combination, index) =>
      sql`when ${hasExactly(combination.colors)} then ${pick(index, combination.label)}`,
  );
  return sql`(case ${sql.join(whens, sql` `)} end)`;
}

/**
 * How a collection page can be divided into sections, in SQL on printings aliased "p" and sets
 * aliased "s": [order, label] for each way (the game and real collections, design docs 7 and 16).
 */
export const COLLECTION_SECTIONS = {
  none: [sql`0`, sql`''`],
  // Binder order: each color, then each multicolored combination (guilds, shards, wedges, four
  // and five colors), colorless, and lands.
  color: [
    sql`case when p.type_line ~ '\\yLand\\y' and cardinality(p.colors) = 0 then 60
             when cardinality(p.colors) > 1 then ${combinationOf((index) => sql.raw(String(10 + index)))}
             when cardinality(p.colors) = 0 then 50
             else array_position(array['W','U','B','R','G'], p.colors[1]) end`,
    sql`case when p.type_line ~ '\\yLand\\y' and cardinality(p.colors) = 0 then 'Lands'
             when cardinality(p.colors) > 1 then ${combinationOf((_, label) => sql`${label}::text`)}
             when cardinality(p.colors) = 0 then 'Colorless'
             else (array['White','Blue','Black','Red','Green'])[array_position(array['W','U','B','R','G'], p.colors[1])] end`,
  ],
  // The first matching type, in the order players usually sort a collection.
  type: [
    sql`coalesce(array_position(array['Creature','Planeswalker','Instant','Sorcery','Artifact','Enchantment','Battle','Land'],
          (select t from unnest(array['Creature','Planeswalker','Instant','Sorcery','Artifact','Enchantment','Battle','Land']) with ordinality as types(t, n)
            where p.type_line ~ ('\\y' || t || '\\y') order by n limit 1)), 9)`,
    sql`coalesce((select t || 's' from unnest(array['Creature','Planeswalker','Instant','Sorcery','Artifact','Enchantment','Battle','Land']) with ordinality as types(t, n)
            where p.type_line ~ ('\\y' || t || '\\y') order by n limit 1), 'Other')`,
  ],
  rarity: [
    sql`coalesce(array_position(array['mythic','rare','uncommon','common'], p.rarity), 5)`,
    sql`initcap(p.rarity)`,
  ],
  set: [sql`0`, sql`s.name`],
} as const;

/**
 * SQL: printing "p" matches a collection page's color filter: "W", "U", "B", "R", "G" (includes
 * that color), "C" (colorless), "M" (multicolored), or a combination's code such as "GU" (exactly
 * those colors).
 */
export function colorFilter(color: string): SQL {
  const combination = colorCombination(color);
  if (color === "C") return sql`cardinality(p.colors) = 0`;
  if (color === "M") return sql`cardinality(p.colors) > 1`;
  if (combination) return hasExactly(combination.colors);
  return sql`${color} = any(p.colors)`;
}
