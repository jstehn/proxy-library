import { z } from "zod";
import { ok } from "@/shared/kernel";
import { defineBinding } from "../binding";
import { presentCompactCards, presentFullCards, presentOwnedCards } from "../present/get-cards";

type Answer =
  | Readonly<{ detail: "owned"; checked: Parameters<typeof presentOwnedCards>[0] }>
  | Readonly<{
      detail: "compact" | "full";
      cards: Parameters<typeof presentFullCards>[0];
      saltByOracleId?: ReadonlyMap<string, number | null>;
    }>;

export const getCardsBinding = defineBinding({
  name: "get_cards",
  title: "Get card details or batch-check ownership",
  description:
    "Look up 1-100 cards. `detail='owned'` (fast batch check: owned counts, decks), `detail='compact'` (default, up to 25 cards: adds manaCost, typeLine, oracle rules text, wishes), or `detail='full'` (adds store printings & price trend). Prices are omitted unless `includePrice: true` or `detail='full'`.",
  scope: "read",
  readOnly: true,
  input: z.object({
    cards: z.array(z.string().min(1)).min(1).max(100).describe("Card names or ids."),
    detail: z
      .enum(["owned", "compact", "full"])
      .default("compact")
      .describe("Response detail level: 'owned', 'compact' (default), or 'full'."),
    includePrice: z
      .boolean()
      .default(false)
      .describe("Include store price in cents (default false; always included in detail='full')."),
    includeSets: z
      .boolean()
      .default(false)
      .describe(
        "Include a flat deduplicated list of enabled set codes per card (for detail='compact').",
      ),
    fields: z
      .array(z.string().min(1).max(40))
      .max(20)
      .optional()
      .describe("Project each card to only these fields (e.g. ['name', 'salt', 'ownedGame'])."),
    knownCards: z
      .array(z.string().min(1))
      .max(200)
      .optional()
      .describe("Card names already seen in this session; suppresses repeated oracle text."),
    force: z
      .boolean()
      .default(false)
      .describe("When true, ignore knownCards and always return full oracle text."),
    cursor: z
      .number()
      .int()
      .min(0)
      .optional()
      .describe(
        "Pagination cursor from a previous capped response's `next` field; re-send the same `cards` list with this cursor to get the remaining items.",
      ),
  }),
  async call(capabilities, actor, input) {
    if (input.detail === "owned") {
      const checked = await capabilities.checkOwnedCards(actor, {
        names: input.cards,
      });
      return ok<Answer>({ detail: "owned", checked: checked.value });
    }
    const cards = await capabilities.lookUpCards(actor, {
      queries: input.cards.slice(0, 25),
      includeSets: input.includeSets && input.detail === "compact",
      includeHistory: input.detail === "full",
      includeStorePrintings: input.detail === "full" || input.includePrice,
      includeOwnedOfPrinting: input.detail === "full",
    });
    if (!cards.ok) return cards;
    const foundCards = cards.value
      .filter((entry): entry is Extract<typeof entry, { found: true }> => entry.found)
      .map((entry) => ({ oracleId: entry.card.oracleId, cardName: entry.card.name }));
    const saltResult =
      foundCards.length > 0 && capabilities.saltLookup !== undefined
        ? await capabilities.saltLookup.getCardSalts(foundCards, {
            cacheOnly: input.fields !== undefined && !input.fields.includes("salt"),
          })
        : null;
    const saltByOracleId =
      saltResult !== null
        ? new Map([...saltResult.salts.entries()].map(([id, entry]) => [id, entry.salt]))
        : undefined;
    return ok<Answer>({
      detail: input.detail,
      cards: cards.value,
      ...(saltByOracleId !== undefined && saltByOracleId.size > 0 ? { saltByOracleId } : {}),
    });
  },
  present: (answer, { input }) =>
    answer.detail === "owned"
      ? presentOwnedCards(answer.checked, input.includePrice, input.fields)
      : answer.detail === "full"
        ? presentFullCards(answer.cards, {
            fields: input.fields,
            knownCards: input.force ? undefined : input.knownCards,
            saltByOracleId: answer.saltByOracleId,
          })
        : presentCompactCards(answer.cards, {
            includePrice: input.includePrice,
            includeSets: input.includeSets,
            fields: input.fields,
            knownCards: input.force ? undefined : input.knownCards,
            saltByOracleId: answer.saltByOracleId,
          }),
  describeError: () => ({ kind: "Unexpected", message: "get_cards cannot fail." }),
});
