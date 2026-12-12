import { z } from "zod";
import type {
  CommanderMissing,
  EdhrecDeckComparison,
  EdhrecNotFound,
  EdhrecUnavailable,
} from "@/modules/decks";
import type { EdhrecCommanderData } from "@/modules/catalog";
import { err, ok } from "@/shared/kernel";
import { hasTypeWord, isCreature } from "@/shared/mtg";
import { defineBinding } from "../binding";
import { edhrecHeader } from "../present/edhrec";
import type { ToolError } from "../tool";

type SimilarCommanderSuggestion = Readonly<{
  name: string;
  inclusionPct: number;
  fromCommander: string;
  ownedGame: number;
  ownedReal: number;
  priceCents: number | null;
}>;

type Answer =
  | Readonly<{ kind: "commander"; data: EdhrecCommanderData }>
  | Readonly<{ kind: "deck"; comparison: EdhrecDeckComparison }>
  | Readonly<{
      kind: "similar";
      targetCommander: string;
      similarCommanders: readonly string[];
      cards: readonly SimilarCommanderSuggestion[];
    }>;

type Failure =
  | Readonly<{ kind: "InvalidInput"; message: string }>
  | Readonly<{ kind: "DeckNotFound" }>
  | CommanderMissing
  | EdhrecUnavailable
  | EdhrecNotFound;

const COMMANDER_MECHANIC_TERMS = [
  "artifact",
  "graveyard",
  "sacrifice",
  "discard",
  "mana value",
  "equipment",
  "enchantment",
  "treasure",
  "token",
  "instant",
  "sorcery",
  "land",
  "exile",
  "counter",
  "lifegain",
  "mill",
  "draw",
] as const;

function extractMechanicTerms(text: string): readonly string[] {
  const lower = text.toLowerCase();
  return COMMANDER_MECHANIC_TERMS.filter((term) => lower.includes(term));
}

function isLegalCommanderCard(typeLine: string, text: string | null | undefined): boolean {
  return (
    hasTypeWord(typeLine, ["Legendary"]) &&
    (isCreature(typeLine) || /\bcan be your commander\b/i.test(text ?? ""))
  );
}

export const edhrecLookupBinding = defineBinding({
  name: "edhrec_lookup",
  title: "EDHREC commander & deck comparison",
  description:
    "Fetch EDHREC popularity data for a `commander`, compare a `deckId` against EDHREC, or find `similarTo` commanders with overlapping rules text & color identity and return their high-inclusion missing cards.",
  scope: "read",
  readOnly: true,
  input: z.object({
    commander: z.string().min(1).optional().describe("Commander name (when not passing deckId)."),
    similarTo: z
      .string()
      .min(1)
      .optional()
      .describe(
        "Find commanders with similar rules text and color identity and return their high-inclusion cards.",
      ),
    deckId: z.number().int().positive().optional().describe("Deck id to compare against EDHREC."),
    bracket: z
      .number()
      .int()
      .min(1)
      .max(5)
      .optional()
      .describe("Optional EDHREC bracket filter (1-5)."),
    theme: z.string().min(1).max(80).optional().describe("Optional EDHREC theme slug."),
    limit: z
      .number()
      .int()
      .min(1)
      .max(40)
      .default(15)
      .describe("Max cards to return (default 15)."),
  }),
  async call(capabilities, actor, input) {
    if (input.similarTo !== undefined) {
      let targetName = input.similarTo.trim();
      const deckNames = new Set<string>();
      let deckCommanderName: string | undefined;
      if (input.deckId !== undefined) {
        const overview = await capabilities.deckOverview(actor, { deckId: input.deckId });
        if (overview.ok) {
          for (const line of overview.value.view.lines) {
            deckNames.add(line.name.trim().toLowerCase());
            if (
              line.board === "commander" &&
              deckCommanderName === undefined &&
              line.name.toLowerCase().includes(targetName.toLowerCase())
            ) {
              deckCommanderName = line.name;
            }
          }
        }
      }
      if (deckCommanderName !== undefined) {
        targetName = deckCommanderName;
      }

      const lookup = await capabilities.lookUpCards(actor, {
        queries: [targetName],
        includeSets: false,
        includeHistory: false,
        includeStorePrintings: false,
        includeOwnedOfPrinting: false,
      });
      const targetCard = lookup.ok ? lookup.value.find((entry) => entry.found) : undefined;
      const targetText =
        targetCard && targetCard.found
          ? targetCard.faces
              .map((face) => (face as { text?: string }).text ?? "")
              .filter(Boolean)
              .join(" ")
          : targetName;
      const targetColors = new Set(
        targetCard && targetCard.found ? targetCard.card.colorIdentity : [],
      );
      const colorFilter =
        targetCard && targetCard.found
          ? targetColors.size === 0
            ? "id=c"
            : `id<=${[...targetColors].join("")}`
          : "";
      const commanderBaseFilter = [
        't:legendary (t:creature or o:"can be your commander")',
        colorFilter,
      ]
        .filter(Boolean)
        .join(" ");

      const mechanics = extractMechanicTerms(targetText);
      const catalogQueries: Array<{ synergy: string; search: string }> = [];
      if (mechanics.length >= 2) {
        const pair = mechanics
          .slice(0, 2)
          .map((term) => (term.includes(" ") ? `o:"${term}"` : `o:${term}`))
          .join(" ");
        catalogQueries.push({
          synergy: "shared_mechanics",
          search: `${commanderBaseFilter} ${pair}`,
        });
      }
      if (mechanics.length >= 1) {
        const primary = mechanics[0].includes(" ") ? `o:"${mechanics[0]}"` : `o:${mechanics[0]}`;
        catalogQueries.push({
          synergy: "primary_mechanic",
          search: `${commanderBaseFilter} ${primary}`,
        });
      }

      const [semantic, catalogFound] = await Promise.all([
        capabilities.deckSearch.semantic({
          userId: actor.userId,
          concept: `${targetName}: ${targetText}`,
          filter: commanderBaseFilter,
          where: "both",
          limit: 20,
        }),
        catalogQueries.length > 0 &&
        typeof capabilities.deckSearch.searchCatalogQueries === "function"
          ? capabilities.deckSearch.searchCatalogQueries({
              userId: actor.userId,
              queries: catalogQueries,
              where: "both",
              perQuery: 20,
              maxPriceCents: null,
            })
          : null,
      ]);

      const scored = new Map<string, { name: string; score: number }>();
      const addCandidate = (
        name: string,
        typeLine: string,
        text: string | null | undefined,
        baseScore: number,
      ) => {
        if (name.trim().toLowerCase() === targetName.toLowerCase()) return;
        if (!isLegalCommanderCard(typeLine, text)) return;
        const key = name.trim().toLowerCase();
        const textLower = (text ?? "").toLowerCase();
        const overlap = mechanics.filter((term) => textLower.includes(term)).length;
        const delta = baseScore + overlap * 3;
        const prev = scored.get(key);
        if (prev === undefined) {
          scored.set(key, { name, score: delta });
        } else {
          scored.set(key, { name: prev.name, score: prev.score + baseScore });
        }
      };

      if (semantic.ok) {
        const semanticCards = [...semantic.value.owned, ...semantic.value.store].map(
          (entry) => entry.card,
        );
        for (let idx = 0; idx < semanticCards.length; idx += 1) {
          const card = semanticCards[idx];
          addCandidate(card.name, card.typeLine, card.text, Math.max(1, 10 - idx));
        }
      }
      if (catalogFound !== null && catalogFound.ok) {
        for (const card of catalogFound.value.cards) {
          addCandidate(card.name, card.typeLine, card.text, 4);
        }
      }

      const uniqueCommanders = [...scored.values()]
        .sort((left, right) => right.score - left.score || left.name.localeCompare(right.name))
        .map((entry) => entry.name)
        .slice(0, 10);

      // Filter candidate commanders to matching/subset color identity when known.
      let filteredCommanders = uniqueCommanders;
      if (targetColors.size > 0 && uniqueCommanders.length > 0) {
        const details = await capabilities.lookUpCards(actor, {
          queries: uniqueCommanders,
          includeSets: false,
          includeHistory: false,
          includeStorePrintings: false,
          includeOwnedOfPrinting: false,
        });
        if (details.ok) {
          const allowed = new Set(
            details.value
              .filter(
                (entry): entry is Extract<typeof entry, { found: true }> =>
                  entry.found && entry.card.colorIdentity.every((color) => targetColors.has(color)),
              )
              .map((entry) => entry.card.name.toLowerCase()),
          );
          filteredCommanders = uniqueCommanders.filter((name) => allowed.has(name.toLowerCase()));
        }
      }

      const byCard = new Map<
        string,
        { name: string; inclusionPct: number; fromCommander: string }
      >();
      const usedCommanders: string[] = [];
      for (const similarName of filteredCommanders) {
        if (usedCommanders.length >= 3) break;
        const page = await capabilities.edhrec.forCommander({
          commander: similarName,
          theme: input.theme,
        });
        if (!page.ok) continue;
        usedCommanders.push(similarName);
        for (const item of page.value.cards) {
          const key = item.name.trim().toLowerCase();
          if (deckNames.has(key)) continue;
          const prev = byCard.get(key);
          if (prev === undefined || item.inclusionPct > prev.inclusionPct) {
            byCard.set(key, {
              name: item.name,
              inclusionPct: Math.round(item.inclusionPct),
              fromCommander: similarName,
            });
          }
        }
      }

      const top = [...byCard.values()]
        .sort((left, right) => right.inclusionPct - left.inclusionPct)
        .slice(0, Math.min(input.limit, 15));

      const ownedResult =
        top.length > 0
          ? await capabilities.checkOwnedCards(actor, { names: top.map((item) => item.name) })
          : null;
      const ownedByName = new Map(
        (ownedResult?.ok ? ownedResult.value : [])
          .filter((entry): entry is Extract<typeof entry, { inCatalog: true }> => entry.inCatalog)
          .map((entry) => [entry.name.trim().toLowerCase(), entry]),
      );

      const cards: SimilarCommanderSuggestion[] = top.map((item) => {
        const owned = ownedByName.get(item.name.trim().toLowerCase());
        return {
          name: item.name,
          inclusionPct: item.inclusionPct,
          fromCommander: item.fromCommander,
          ownedGame: owned?.ownedGame ?? 0,
          ownedReal: owned?.ownedReal ?? 0,
          priceCents: owned?.cheapestPriceCents ?? null,
        };
      });

      return ok<Answer>({
        kind: "similar",
        targetCommander: targetName,
        similarCommanders: usedCommanders,
        cards,
      });
    }

    if (input.deckId !== undefined) {
      const comparison = await capabilities.edhrec.compareDeck({
        userId: actor.userId,
        deckId: input.deckId,
        theme: input.theme,
      });
      return comparison.ok
        ? ok<Answer>({ kind: "deck", comparison: comparison.value })
        : comparison;
    }
    if (!input.commander) {
      return err<Failure>({
        kind: "InvalidInput",
        message: "Provide `commander` or `deckId`.",
      });
    }
    const page = await capabilities.edhrec.forCommander({
      commander: input.commander,
      theme: input.theme,
    });
    return page.ok ? ok<Answer>({ kind: "commander", data: page.value }) : page;
  },
  present(answer, { input }) {
    if (answer.kind === "similar") {
      return {
        targetCommander: answer.targetCommander,
        similarCommanders: answer.similarCommanders,
        cards: answer.cards,
      };
    }
    if (answer.kind === "commander") {
      const { data } = answer;
      return {
        ...edhrecHeader(data, input.theme),
        themes: data.themes.slice(0, 20),
        totalCards: data.cards.length,
        cards: data.cards.slice(0, input.limit),
        averageDecklist: data.averageDecklist,
      };
    }
    const { comparison } = answer;
    return {
      ...edhrecHeader(comparison.data, input.theme),
      inDeckWithEdhrec: comparison.inDeckWithEdhrec,
      highInclusionNotInDeck: comparison.highInclusionNotInDeck,
      inDeckNotOnEdhrec: comparison.inDeckNotOnEdhrec,
      ...(comparison.leftOutAvoid.length > 0 ? { leftOutAvoid: comparison.leftOutAvoid } : {}),
    };
  },
  describeError(failure, { input }): ToolError {
    switch (failure.kind) {
      case "InvalidInput":
        return failure;
      case "DeckNotFound":
        return {
          kind: "DeckNotFound",
          message: `Deck ${input.deckId} isn't one of your decks. Call list_decks to see their ids.`,
        };
      case "CommanderMissing":
        return {
          kind: "CommanderMissing",
          message: "Put a commander on the commander board first before calling compare_to_edhrec.",
        };
      case "EdhrecUnavailable":
        return {
          kind: "EdhrecUnavailable",
          message: `Could not reach EDHREC: ${failure.reason}.`,
        };
      case "EdhrecNotFound":
        return {
          kind: "EdhrecNotFound",
          message: `No EDHREC page found for "${failure.commander}".`,
        };
    }
  },
});
