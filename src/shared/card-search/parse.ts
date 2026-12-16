import {
  COLOR_COMBINATIONS,
  type ManaColor,
  type Tag,
  TAGS,
  type Theme,
  THEMES,
} from "@/shared/mtg";

// The card search language (design docs 14 and 15), modeled on Scryfall's and used by every card
// search box. Pure: text in, a tree of conditions out, plus notes about anything it couldn't
// read. The SQL lives in ./sql.ts.
//
//   bolt                   name contains "bolt"
//   o:"draw a card"        rules text contains the phrase
//   t:legendary t:creature type line contains both
//   c:rw  c<=bg  c:m       colors (at least red and white; within black-green; multicolored)
//   id<=esper              color identity within white-blue-black
//   mv<=2  pow>=4          mana value, power, toughness
//   -t:land  (a or b)      not, or, parentheses
//   !"Lightning Bolt"      exactly that name
//   o:/draw (a|two)/       a regular expression (names, rules text, type line, artist)
//   kw:flying is:mdfc usd<1 year>=2024 own=0 …   see KEYWORDS below
//   tag:ramp theme:tokens pow>tou mv:even o:"when ~ dies" is:shockland   (design doc 28)

type Color = ManaColor;

/** The fields a search term can be about. */
export type SearchField =
  | "name"
  | "oracle"
  | "type"
  | "color"
  | "identity"
  | "manaValue"
  | "mana"
  | "power"
  | "toughness"
  | "powTou"
  | "devotion"
  | "rarity"
  | "set"
  | "setType"
  | "format"
  | "is"
  | "keyword"
  | "loyalty"
  | "defense"
  | "artist"
  | "number"
  | "produces"
  | "usd"
  | "year"
  | "date"
  | "border"
  | "frame"
  | "layout"
  | "edhrec"
  | "prints"
  | "sets"
  | "in"
  | "flavor"
  | "watermark"
  | "stamp"
  | "illustrations"
  | "own"
  | "free"
  | "real"
  | "tag"
  | "theme"
  | "banned"
  | "restricted"
  | "fullOracle";

/** Numbers a term can compare with each other on the same card: `pow>tou`, `pow>=mv`, `pt>mv`. */
export type ComparableField =
  "power" | "toughness" | "powTou" | "loyalty" | "defense" | "manaValue";

export type Comparison = "=" | "!=" | "<" | "<=" | ">" | ">=" | ":";

/**
 * One condition, e.g. `mv<=2` is { field: "manaValue", comparison: "<=", value: "2" }. `o:/x/`
 * has the value "x" and `isPattern: true`: a regular expression rather than plain words.
 */
export type SearchTerm = Readonly<{
  field: SearchField;
  comparison: Comparison;
  value: string;
  isPattern?: boolean;
  /** `pow>tou` compares with another number on the card instead of `value`. */
  compareTo?: ComparableField;
}>;

export type SearchNode =
  | Readonly<{ kind: "all" }> // an empty search matches everything
  | Readonly<{ kind: "term"; term: SearchTerm }>
  | Readonly<{ kind: "not"; child: SearchNode }>
  | Readonly<{ kind: "and"; children: readonly SearchNode[] }>
  | Readonly<{ kind: "or"; children: readonly SearchNode[] }>;

export type ParsedSearch = Readonly<{
  node: SearchNode;
  /** Parts that were ignored, in words, e.g. `Unknown keyword "foo:" (ignored)`. */
  notes: readonly string[];
}>;

/** Keywords and their aliases, as Scryfall spells them. */
const KEYWORDS: Readonly<Record<string, SearchField>> = {
  o: "oracle",
  oracle: "oracle",
  t: "type",
  type: "type",
  c: "color",
  color: "color",
  colors: "color",
  id: "identity",
  ci: "identity",
  identity: "identity",
  commander: "identity",
  coloridentity: "identity",
  mv: "manaValue",
  cmc: "manaValue",
  manavalue: "manaValue",
  m: "mana",
  mana: "mana",
  pow: "power",
  power: "power",
  tou: "toughness",
  toughness: "toughness",
  pt: "powTou",
  powtou: "powTou",
  dev: "devotion",
  devotion: "devotion",
  r: "rarity",
  rarity: "rarity",
  s: "set",
  set: "set",
  e: "set",
  edition: "set",
  st: "setType",
  set_type: "setType",
  f: "format",
  format: "format",
  legal: "format",
  is: "is",
  name: "name",
  kw: "keyword",
  keyword: "keyword",
  loy: "loyalty",
  loyalty: "loyalty",
  def: "defense",
  defense: "defense",
  a: "artist",
  artist: "artist",
  cn: "number",
  number: "number",
  produces: "produces",
  usd: "usd",
  year: "year",
  date: "date",
  border: "border",
  frame: "frame",
  layout: "layout",
  edhrec: "edhrec",
  edhrec_rank: "edhrec",
  prints: "prints",
  sets: "sets",
  in: "in",
  ft: "flavor",
  flavor: "flavor",
  wm: "watermark",
  watermark: "watermark",
  stamp: "stamp",
  security_stamp: "stamp",
  illustrations: "illustrations",
  own: "own",
  owned: "own",
  free: "free",
  spare: "free",
  real: "real",
  tag: "tag",
  role: "tag",
  theme: "theme",
  banned: "banned",
  restricted: "restricted",
  fo: "fullOracle",
  fulloracle: "fullOracle",
};

/** Keywords borrowed from Scryfall's tagger, read as this app's tags and themes. */
const TAGGER_KEYWORDS = new Set(["otag", "oracletag", "function"]);

type TaggerEntry =
  Readonly<{ field: "tag"; value: Tag }> | Readonly<{ field: "theme"; value: Theme }>;

/** Scryfall tagger values that mean one of this app's tags or themes (design docs 28 and 38). */
const TAGGER_ALIASES: Readonly<Record<string, TaggerEntry>> = {
  ...(Object.fromEntries(TAGS.map((tag) => [tag, { field: "tag", value: tag }])) as Record<
    Tag,
    TaggerEntry
  >),
  ...(Object.fromEntries(
    THEMES.map((theme) => [theme, { field: "theme", value: theme }]),
  ) as Record<Theme, TaggerEntry>),
  "mana-rock": { field: "tag", value: "ramp" },
  "mana-dork": { field: "tag", value: "ramp" },
  "land-ramp": { field: "tag", value: "ramp" },
  "card-draw": { field: "tag", value: "draw" },
  "card-advantage": { field: "tag", value: "draw" },
  "board-wipe": { field: "tag", value: "wipe" },
  sweeper: { field: "tag", value: "wipe" },
  wrath: { field: "tag", value: "wipe" },
  counterspell: { field: "tag", value: "counter" },
  "hexproof-granter": { field: "tag", value: "protection" },
  "+1/+1-counters": { field: "theme", value: "counters" },
  proliferate: { field: "theme", value: "counters" },
  "token-maker": { field: "theme", value: "tokens" },
  "token-generator": { field: "theme", value: "tokens" },
  populate: { field: "theme", value: "creature-tokens" },
  "creature-token": { field: "theme", value: "creature-tokens" },
  "artifact-token": { field: "theme", value: "artifact-tokens" },
  treasure: { field: "theme", value: "treasures" },
  "treasure-maker": { field: "theme", value: "treasures" },
  "treasure-generator": { field: "theme", value: "treasures" },
  foods: { field: "theme", value: "food" },
  "food-maker": { field: "theme", value: "food" },
  clue: { field: "theme", value: "clues" },
  investigate: { field: "theme", value: "clues" },
  "sacrifice-outlet": { field: "theme", value: "sacrifice" },
  aristocrats: { field: "theme", value: "sacrifice" },
  recursion: { field: "theme", value: "graveyard" },
  reanimation: { field: "theme", value: "graveyard" },
  reanimator: { field: "theme", value: "graveyard" },
  mill: { field: "theme", value: "graveyard" },
  artifact: { field: "theme", value: "artifacts" },
  "artifact-matters": { field: "theme", value: "artifacts" },
  enchantment: { field: "theme", value: "enchantments" },
  enchantress: { field: "theme", value: "enchantments" },
  "life-gain": { field: "theme", value: "lifegain" },
  spellslinger: { field: "theme", value: "spells" },
  magecraft: { field: "theme", value: "spells" },
  "lands-matter": { field: "theme", value: "landfall" },
  auras: { field: "theme", value: "equipment" },
  voltron: { field: "theme", value: "equipment" },
  political: { field: "theme", value: "politics" },
  pillowfort: { field: "theme", value: "politics" },
  "forced-combat": { field: "theme", value: "goad" },
  vote: { field: "theme", value: "voting" },
  council: { field: "theme", value: "voting" },
  grouphug: { field: "theme", value: "group-hug" },
  hug: { field: "theme", value: "group-hug" },
  initiative: { field: "theme", value: "monarch" },
  dungeon: { field: "theme", value: "monarch" },
  eachopponent: { field: "theme", value: "each-opponent" },
  "group-slug": { field: "theme", value: "each-opponent" },
  groupslug: { field: "theme", value: "each-opponent" },
  flicker: { field: "theme", value: "blink" },
  wheel: { field: "theme", value: "wheels" },
  discard: { field: "theme", value: "wheels" },
  clone: { field: "theme", value: "clones" },
  copy: { field: "theme", value: "clones" },
  steal: { field: "theme", value: "theft" },
  superfriends: { field: "theme", value: "planeswalkers" },
  planeswalker: { field: "theme", value: "planeswalkers" },
  legendary: { field: "theme", value: "legends" },
  "legends-matter": { field: "theme", value: "legends" },
  historic: { field: "theme", value: "legends" },
  "impulse-draw": { field: "theme", value: "exile" },
  cascade: { field: "theme", value: "exile" },
  discover: { field: "theme", value: "exile" },
  foretell: { field: "theme", value: "exile" },
  extracombat: { field: "theme", value: "extra-combat" },
  "extra-combats": { field: "theme", value: "extra-combat" },
  tax: { field: "theme", value: "stax" },
  taxes: { field: "theme", value: "stax" },
  hatebears: { field: "theme", value: "stax" },
  infect: { field: "theme", value: "poison" },
  toxic: { field: "theme", value: "poison" },
  vehicle: { field: "theme", value: "vehicles" },
  mount: { field: "theme", value: "vehicles" },
  mounts: { field: "theme", value: "vehicles" },
};

/** The tag or theme a tagger value stands for, or null. `removal-…` values are all removal. */
function taggerAlias(value: string): { field: "tag" | "theme"; value: string } | null {
  const text = value.toLowerCase();
  if (text.startsWith("removal-")) return { field: "tag", value: "removal" };
  return TAGGER_ALIASES[text] ?? null;
}

/** The canonical theme name for a `theme:` value or synonym (`treasure` → `treasures`), or null. */
export function canonicalTheme(value: string): Theme | null {
  const alias = TAGGER_ALIASES[value.trim().toLowerCase()];
  return alias?.field === "theme" ? alias.value : null;
}

/** What `pow>tou` may name on its right: the numbers on a card, under their keywords. */
const COMPARABLE: Readonly<Record<string, ComparableField>> = {
  pow: "power",
  power: "power",
  tou: "toughness",
  toughness: "toughness",
  pt: "powTou",
  powtou: "powTou",
  loy: "loyalty",
  loyalty: "loyalty",
  def: "defense",
  defense: "defense",
  mv: "manaValue",
  cmc: "manaValue",
  manavalue: "manaValue",
};
const COMPARABLE_FIELDS = new Set<SearchField>(Object.values(COMPARABLE));

const NUMERIC_FIELDS = new Set<SearchField>([
  "manaValue",
  "power",
  "toughness",
  "powTou",
  "loyalty",
  "defense",
  "usd",
  "year",
  "edhrec",
  "prints",
  "sets",
  "illustrations",
  "own",
  "free",
  "real",
]);
/** Text fields that accept a /regular expression/ instead of words. */
const PATTERN_FIELDS = new Set<SearchField>([
  "name",
  "oracle",
  "fullOracle",
  "type",
  "artist",
  "flavor",
]);
/** The longest regular expression accepted, so a search can't ask the database for too much. */
export const MAX_PATTERN_LENGTH = 100;

/** Every `is:` value, grouped as the search help shows them. */
export const IS_VALUES = {
  finish: ["foil", "nonfoil", "etched"],
  layout: [
    "dfc",
    "doublefaced",
    "doublesided",
    "transform",
    "mdfc",
    "split",
    "adventure",
    "flip",
    "meld",
    "saga",
    "class",
    "reversible",
    "leveler",
    "room",
    "case",
    "battle",
    "aftermath",
    "prototype",
    "mutate",
  ],
  treatment: [
    "showcase",
    "borderless",
    "extendedart",
    "fullart",
    "full",
    "serialized",
    "promo",
    "ub",
    "universesbeyond",
    "boosterfun",
    "textless",
    "spotlight",
    "booster",
  ],
  frame: ["old", "new", "modern", "future", "inverted", "nyxtouched", "tombstone", "colorshifted"],
  kind: [
    "commander",
    "brawler",
    "companion",
    "partner",
    "permanent",
    "spell",
    "historic",
    "legendary",
    "vanilla",
    "frenchvanilla",
    "bear",
    "modal",
    "party",
    "outlaw",
    "hybrid",
    "phyrexian",
    "etb",
    "reprint",
    "firstprint",
    "reserved",
    "funny",
    "acorn",
  ],
  land: [
    "basic",
    "fetchable",
    "dual",
    "shockland",
    "fetchland",
    "checkland",
    "fastland",
    "slowland",
    "bondland",
    "crowdland",
    "painland",
    "filterland",
    "horizonland",
    "canopyland",
    "tangoland",
    "battleland",
    "shadowland",
    "snarl",
    "bounceland",
    "karoo",
    "scryland",
    "surveilland",
    "gainland",
    "verge",
    "triome",
    "triland",
    "cycleland",
    "bicycleland",
    "storageland",
    "manland",
    "creatureland",
    "pathway",
    "tapland",
  ],
  // Commander brackets (design doc 31): "gc" is short for "gamechanger".
  bracket: ["gamechanger", "gc", "fastmana", "landdenial", "extraturn"],
} as const;
const ALL_IS_VALUES = new Set<string>(Object.values(IS_VALUES).flat());
export const BORDERS = ["black", "white", "borderless", "silver", "gold", "yellow"] as const;
export const FRAME_VERSIONS = ["1993", "1997", "2003", "2015", "future"] as const;
export const SECURITY_STAMPS = ["oval", "triangle", "acorn", "circle", "arena", "heart"] as const;
const RARITIES = new Set(["common", "uncommon", "rare", "mythic", "special", "bonus"]);
const RARITY_SHORT: Readonly<Record<string, string>> = {
  c: "common",
  u: "uncommon",
  r: "rare",
  m: "mythic",
};

// --- Words -------------------------------------------------------------------------------

type Token =
  | Readonly<{ kind: "open"; negated: boolean }>
  | Readonly<{ kind: "close" }>
  | Readonly<{ kind: "or" }>
  | Readonly<{ kind: "word"; text: string; negated: boolean }>;

/**
 * Splits the search into words, keeping quoted phrases together (`o:"draw a card"` or
 * `o:'draw a card'` is one word) and noting a leading `-` (not), including `-(…)`.
 */
function tokenize(text: string): Token[] {
  const tokens: Token[] = [];
  let index = 0;
  while (index < text.length) {
    const character = text[index];
    if (/\s/.test(character)) {
      index++;
    } else if (character === "(") {
      tokens.push({ kind: "open", negated: false });
      index++;
    } else if (character === ")") {
      tokens.push({ kind: "close" });
      index++;
    } else if (character === "-" && text[index + 1] === "(") {
      tokens.push({ kind: "open", negated: true });
      index += 2;
    } else {
      let negated = false;
      if (character === "-" && index + 1 < text.length && !/\s/.test(text[index + 1])) {
        negated = true;
        index++;
      }
      let word = "";
      let quoteChar: '"' | "'" | null = null;
      let inPattern = false;
      while (index < text.length) {
        const next = text[index];
        if (inPattern) {
          // Inside /…/ everything counts, spaces and parentheses too; "\/" is a literal slash.
          word += next;
          if (next === "\\" && index + 1 < text.length) word += text[++index];
          else if (next === "/") inPattern = false;
        } else if (quoteChar !== null) {
          if (
            next === "\\" &&
            index + 1 < text.length &&
            (text[index + 1] === quoteChar || text[index + 1] === "\\")
          ) {
            word += text[++index];
          } else if (next === quoteChar) {
            quoteChar = null;
          } else {
            word += next;
          }
        } else if (next === "/" && /^(!?|[a-z_]+(<=|>=|!=|=|<|>|:))$/i.test(word)) {
          word += next; // a pattern starts right after the keyword (or at the word's start)
          inPattern = true;
        } else if (next === '"') {
          quoteChar = '"';
        } else if (
          next === "'" &&
          (word === "" ||
            word === "!" ||
            word.endsWith(":") ||
            word.endsWith("=") ||
            word.endsWith("<") ||
            word.endsWith(">"))
        ) {
          quoteChar = "'";
        } else if (/\s/.test(next) || next === "(" || next === ")") {
          break;
        } else {
          word += next;
        }
        index++;
      }
      if (!negated && word.toLowerCase() === "or") tokens.push({ kind: "or" });
      else if (word !== "") tokens.push({ kind: "word", text: word, negated });
    }
  }
  return tokens;
}

/** `mv<=2` → { keyword: "mv", comparison: "<=", value: "2" }; a bare word has no keyword. */
function splitWord(word: string): {
  keyword: string | null;
  comparison: Comparison;
  value: string;
} {
  const match = /^([a-z_]+)(<=|>=|!=|=|<|>|:)(.*)$/i.exec(word);
  if (match === null) return { keyword: null, comparison: ":", value: word };
  return { keyword: match[1].toLowerCase(), comparison: match[2] as Comparison, value: match[3] };
}

// --- Parsing -----------------------------------------------------------------------------

/**
 * Parses a search. Words next to each other must all match (and); `or` between them means
 * either; parentheses group. Unknown keywords and unreadable values are left out and noted,
 * like Scryfall, so a typo never empties the results.
 */
export function parseSearch(text: string): ParsedSearch {
  const tokens = tokenize(text);
  const notes: string[] = [];
  let position = 0;

  function parseOr(): SearchNode {
    const options: SearchNode[] = [parseAnd()];
    while (tokens[position]?.kind === "or") {
      position++;
      options.push(parseAnd());
    }
    return simplify({ kind: "or", children: options });
  }

  function parseAnd(): SearchNode {
    const parts: SearchNode[] = [];
    while (position < tokens.length) {
      const token = tokens[position];
      if (token.kind === "or" || token.kind === "close") break;
      position++;
      if (token.kind === "open") {
        const inner = parseOr();
        if (tokens[position]?.kind === "close") position++;
        else notes.push("A parenthesis isn't closed (treated as closed at the end)");
        parts.push(token.negated ? { kind: "not", child: inner } : inner);
      } else if (token.kind === "word") {
        const node = wordNode(token.text, notes);
        if (node !== null) parts.push(token.negated ? { kind: "not", child: node } : node);
      }
    }
    return simplify({ kind: "and", children: parts });
  }

  const node = parseOr();
  while (position < tokens.length) {
    // A stray ")" with nothing open: skip it and read on.
    if (tokens[position].kind === "close") notes.push('An extra ")" was ignored');
    position++;
  }
  return { node, notes };
}

/** One word as a condition, or null (with a note) when it can't be read. */
function wordNode(word: string, notes: string[]): SearchNode | null {
  // !name: exactly this name (`!"Lightning Bolt"`; the quotes are already gone).
  if (word.startsWith("!") && word.length > 1) {
    return { kind: "term", term: { field: "name", comparison: "=", value: word.slice(1) } };
  }
  const { keyword, comparison, value: rawValue } = splitWord(word);
  const pattern = patternIn(rawValue);
  if (keyword === null) {
    if (pattern === undefined) {
      return { kind: "term", term: { field: "name", comparison: ":", value: rawValue } };
    }
    const problem = patternProblem(pattern);
    if (problem !== null) {
      notes.push(`${problem} (ignored)`);
      return null;
    }
    return {
      kind: "term",
      term: { field: "name", comparison: ":", value: pattern, isPattern: true },
    };
  }

  // `not:<value>` is Scryfall's shorthand for `-is:<value>`.
  if (keyword === "not") {
    if (rawValue === "") {
      notes.push(`"${word}" has no value (ignored)`);
      return null;
    }
    if (comparison !== ":" && comparison !== "=") {
      notes.push(`"${comparison}" doesn't apply to text (ignored)`);
      return null;
    }
    if (!ALL_IS_VALUES.has(rawValue.toLowerCase())) {
      notes.push(`"not:${rawValue}" isn't supported (see Search help) (ignored)`);
      return null;
    }
    return {
      kind: "not",
      child: { kind: "term", term: { field: "is", comparison: ":", value: rawValue } },
    };
  }

  if (TAGGER_KEYWORDS.has(keyword) && rawValue !== "" && pattern === undefined) {
    const alias = taggerAlias(rawValue);
    if (alias === null) {
      notes.push(
        `"${keyword}:${rawValue}" isn't one of this app's tags; use tag:, theme: or o:/…/ (ignored)`,
      );
      return null;
    }
    const negate = comparison === "!=";
    return {
      kind: "term",
      term: { field: alias.field, comparison: negate ? "!=" : ":", value: alias.value },
    };
  }
  const field = KEYWORDS[keyword];
  if (field === undefined) {
    notes.push(`Unknown keyword "${keyword}${comparison}" (ignored)`);
    return null;
  }
  if (rawValue === "") {
    notes.push(`"${word}" has no value (ignored)`);
    return null;
  }
  if (pattern !== undefined) {
    const problem = PATTERN_FIELDS.has(field)
      ? comparison === ":" || comparison === "="
        ? patternProblem(pattern)
        : `"${comparison}" doesn't apply to a pattern`
      : `"${keyword}${comparison}" doesn't take a /pattern/`;
    if (problem !== null) {
      notes.push(`${problem} (ignored)`);
      return null;
    }
    return { kind: "term", term: { field, comparison: ":", value: pattern, isPattern: true } };
  }
  const value = rawValue;
  const other = COMPARABLE[value.toLowerCase()];
  if (COMPARABLE_FIELDS.has(field) && other !== undefined) {
    if (other === field) {
      notes.push(`"${word}" compares a number with itself (ignored)`);
      return null;
    }
    const exactly = comparison === ":" ? "=" : comparison;
    return { kind: "term", term: { field, comparison: exactly, value: other, compareTo: other } };
  }
  const problem = valueProblem(field, comparison, value);
  if (problem !== null) {
    notes.push(`${problem} (ignored)`);
    return null;
  }
  const normalizedValue = field === "theme" ? (canonicalTheme(value) ?? value) : value;
  return { kind: "term", term: { field, comparison, value: normalizedValue } };
}

function isNonNegativeInteger(value: string): boolean {
  if (value.length === 0) return false;
  for (const character of value) {
    if (character < "0" || character > "9") return false;
  }
  return true;
}

/** Whether a string looks like a 2-6 character set code (e.g. `blb`, `mh3`), not a plain year. */
export function isSetCode(value: string): boolean {
  if (value.length < 2 || value.length > 6) return false;
  let hasLetter = false;
  for (const character of value.toLowerCase()) {
    const isLetter = character >= "a" && character <= "z";
    const isDigit = character >= "0" && character <= "9";
    if (!isLetter && !isDigit) return false;
    if (isLetter) hasLetter = true;
  }
  return hasLetter;
}

function isOnlyCharacters(value: string, allowed: string): boolean {
  if (value.length === 0) return false;
  for (const character of value.toLowerCase()) {
    if (!allowed.includes(character)) return false;
  }
  return true;
}

const STAR_STAT_FIELDS = new Set<SearchField>(["power", "toughness", "loyalty", "defense"]);

function valueProblem(field: SearchField, comparison: Comparison, value: string): string | null {
  if (field === "manaValue" && /^(even|odd)$/i.test(value)) {
    return comparison === ":" || comparison === "=" || comparison === "!="
      ? null
      : `"${comparison}" doesn't apply to even or odd`;
  }
  if (STAR_STAT_FIELDS.has(field) && value === "*") {
    return comparison === ":" || comparison === "=" || comparison === "!="
      ? null
      : `"${comparison}" doesn't apply to "*"`;
  }
  if (field === "year" && isSetCode(value)) return null;
  if (NUMERIC_FIELDS.has(field) && !/^-?\d+(\.\d+)?$/.test(value)) {
    return `"${value}" isn't a number`;
  }
  if ((field === "color" || field === "identity") && parseColors(value) === null) {
    return `"${value}" isn't a color`;
  }
  if (field === "mana" && parseManaQuery(value).isEmpty) {
    return `"${value}" isn't a mana cost`;
  }
  if (field === "devotion" && !isNonNegativeInteger(value) && !isOnlyCharacters(value, "wubrg")) {
    return `"${value}" isn't a devotion value (colors like ggg or a number)`;
  }
  if (field === "rarity" && rarityName(value) === null) return `"${value}" isn't a rarity`;
  if (field === "is" && !ALL_IS_VALUES.has(value.toLowerCase())) {
    return `"is:${value}" isn't supported (see Search help)`;
  }
  if (field === "tag" && !(TAGS as readonly string[]).includes(value.toLowerCase())) {
    return `"tag:${value}" isn't a tag (${TAGS.join(", ")})`;
  }
  if (field === "theme" && canonicalTheme(value) === null) {
    return `"theme:${value}" isn't a theme (${THEMES.join(", ")})`;
  }
  if ((field === "banned" || field === "restricted") && !/^[a-z]+$/i.test(value)) {
    return `"${value}" isn't a format`;
  }
  if (field === "produces" && !isNonNegativeInteger(value) && !/^[wubrgc]+$/i.test(value)) {
    return `"${value}" isn't a mana color (W, U, B, R, G, C or a number)`;
  }
  if (field === "border" && !BORDERS.some((border) => border === value.toLowerCase())) {
    return `"${value}" isn't a border (${BORDERS.join(", ")})`;
  }
  if (field === "stamp" && !SECURITY_STAMPS.some((stamp) => stamp === value.toLowerCase())) {
    return `"${value}" isn't a security stamp (${SECURITY_STAMPS.join(", ")})`;
  }
  if (field === "date" && !isSetCode(value) && !/^\d{4}(-\d{2}(-\d{2})?)?$/.test(value)) {
    return `"${value}" isn't a date (write 2024, 2024-08, 2024-08-02 or a set code)`;
  }
  if (field === "number" && comparison !== ":" && comparison !== "=" && !/^\d+$/.test(value)) {
    return `"${value}" isn't a number`;
  }
  const textField = [
    "name",
    "oracle",
    "type",
    "set",
    "setType",
    "format",
    "is",
    "keyword",
    "artist",
    "border",
    "frame",
    "layout",
    "in",
    "flavor",
    "watermark",
    "stamp",
    "fullOracle",
    "tag",
    "theme",
    "banned",
    "restricted",
  ].includes(field);
  if (textField && comparison !== ":" && comparison !== "=" && comparison !== "!=") {
    return `"${comparison}" doesn't apply to text`;
  }
  return null;
}

/** The pattern inside `/…/`, or undefined when the value isn't one. */
function patternIn(value: string): string | undefined {
  return value.length >= 2 && value.startsWith("/") && value.endsWith("/")
    ? value.slice(1, -1)
    : undefined;
}

/**
 * Why a regular expression can't be used, or null. It must compile, stay short, and avoid the
 * few JavaScript features Postgres's regular expressions don't have (named groups, \p{…}).
 */
function patternProblem(pattern: string): string | null {
  if (pattern === "") return "An empty /pattern/";
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return `A /pattern/ longer than ${MAX_PATTERN_LENGTH} characters`;
  }
  if (/\(\?<[^=!]|\\[pPk]\{?/.test(pattern)) return `/${pattern}/ uses a feature not supported`;
  try {
    new RegExp(pattern, "i");
  } catch {
    return `/${pattern}/ isn't a valid pattern`;
  }
  return null;
}

/** Removes needless nesting: an "and" of one thing is that thing. */
function simplify(node: SearchNode): SearchNode {
  if (node.kind !== "and" && node.kind !== "or") return node;
  if (node.children.length === 0) return { kind: "all" };
  if (node.children.length === 1) return node.children[0];
  return node;
}

// --- Values ------------------------------------------------------------------------------

const COLOR_NAMES: Readonly<Record<string, readonly Color[]>> = {
  white: ["W"],
  blue: ["U"],
  black: ["B"],
  red: ["R"],
  green: ["G"],
  ...Object.fromEntries(
    COLOR_COMBINATIONS.map((combination) => {
      const name = /\(([^)]+)\)/.exec(combination.label)?.[1] ?? combination.code;
      return [name.toLowerCase().replace(/[^a-z]/g, ""), combination.colors as readonly Color[]];
    }),
  ),
};

/** A color value: "multicolored", "colorless", a count of colors, or a set of colors. */
export type ColorValue =
  | Readonly<{ kind: "multicolored" }>
  | Readonly<{ kind: "colorless" }>
  | Readonly<{ kind: "count"; count: number }>
  | Readonly<{ kind: "colors"; colors: readonly Color[] }>;

/**
 * Reads a color value: letters (`rw`, `wubrg`), color names (`red`), guild, shard and wedge
 * names (`simic`, `esper`, `abzan`), `m` / `multicolor`, `c` / `colorless`, `mono`, or a
 * color count (`0`–`5`). Null if it isn't a color.
 */
export function parseColors(value: string): ColorValue | null {
  const text = value.toLowerCase();
  if (text === "m" || text === "multi" || text === "multicolor" || text === "multicolored") {
    return { kind: "multicolored" };
  }
  if (text === "c" || text === "colorless") return { kind: "colorless" };
  if (text === "mono" || text === "monocolor" || text === "monocolored") {
    return { kind: "count", count: 1 };
  }
  if (isNonNegativeInteger(text)) {
    const count = Number(text);
    return count <= 5 ? { kind: "count", count } : null;
  }
  const named = COLOR_NAMES[text.replace(/[^a-z]/g, "")];
  if (named !== undefined) return { kind: "colors", colors: named };
  if (/^[wubrg]+$/.test(text)) {
    const colors = [...new Set(text.toUpperCase())] as Color[];
    return { kind: "colors", colors };
  }
  return null;
}

/** "m" or "mythic" → "mythic"; null if it isn't a rarity. */
export function rarityName(value: string): string | null {
  const text = value.toLowerCase();
  if (RARITIES.has(text)) return text;
  return RARITY_SHORT[text] ?? null;
}

type ParsedManaQuery = Readonly<{
  /** Generic mana amount (`{2}` → 2, `10g` → 10), or null when no generic component was given. */
  generic: number | null;
  /** Non-generic mana symbols and their counts (`{G}` → 2, `{W/U}` → 1). */
  symbols: ReadonlyMap<string, number>;
  /** True when the input contained no recognizable mana symbols. */
  isEmpty: boolean;
}>;

/**
 * Parses a mana cost query (`{2}{G}{G}`, `2gg`, `10g`, `{W/U}{P}`) into its generic amount and
 * non-generic symbol counts.
 */
export function parseManaQuery(value: string): ParsedManaQuery {
  const symbols = new Map<string, number>();
  let generic: number | null = null;
  const addSymbol = (symbol: string) => symbols.set(symbol, (symbols.get(symbol) ?? 0) + 1);
  const addGeneric = (amount: number) => {
    generic = (generic ?? 0) + amount;
  };
  const upper = value.toUpperCase();
  let index = 0;
  while (index < upper.length) {
    const character = upper[index];
    if (character === "{") {
      const close = upper.indexOf("}", index + 1);
      if (close === -1) break;
      const inner = upper.slice(index + 1, close);
      if (inner.length > 0) {
        if (isNonNegativeInteger(inner)) addGeneric(Number(inner));
        else addSymbol(`{${inner}}`);
      }
      index = close + 1;
    } else if (character >= "0" && character <= "9") {
      let end = index + 1;
      while (end < upper.length && upper[end] >= "0" && upper[end] <= "9") end++;
      addGeneric(Number(upper.slice(index, end)));
      index = end;
    } else if ("WUBRGCXS".includes(character)) {
      addSymbol(`{${character}}`);
      index++;
    } else {
      index++;
    }
  }
  return { generic, symbols, isEmpty: generic === null && symbols.size === 0 };
}

/**
 * The search with one term added, or removed if it's already there: what a quick-filter button
 * does, so the box always shows the whole search. Terms in the same `family` replace each other
 * (one mana value at a time): `family` matches the start of a term, like "mv".
 */
export function toggleTerm(search: string, term: string, family?: RegExp): string {
  const words = search
    .trim()
    .split(/\s+/)
    .filter((word) => word !== "");
  const lower = term.toLowerCase();
  if (words.some((word) => word.toLowerCase() === lower)) {
    return words.filter((word) => word.toLowerCase() !== lower).join(" ");
  }
  const kept = family === undefined ? words : words.filter((word) => !family.test(word));
  return [...kept, term].join(" ");
}

/** Whether the search contains this exact term (a quick-filter button shows it as pressed). */
export function hasTerm(search: string, term: string): boolean {
  const lower = term.toLowerCase();
  return search.split(/\s+/).some((word) => word.toLowerCase() === lower);
}
