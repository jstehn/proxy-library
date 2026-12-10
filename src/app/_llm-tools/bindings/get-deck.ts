import { z } from "zod";
import { ok } from "@/shared/kernel";
import { defineBinding } from "../binding";
import { overviewPartsFor, presentGetDeck } from "../present/get-deck";
import { deckToolError } from "./deck-error";

export const getDeckBinding = defineBinding({
  name: "get_deck",
  title: "Get deck",
  description:
    "Returns a compact deck view (header, profile summary, primer section headings, card lines, bracket, problems). Oracle text and full card notes are off by default to save tokens (`NOTE` marks cards with notes); pass `includeText: true` the first time you pull a deck, `include: ['notes']` for card notes, or `primerSection: '<heading>' | 'all'` to read the primer without the card list. Pass `include` for 'facts', 'signals', 'mana_plan', 'primer', 'notes', 'prices', etc. 'facts', 'signals' and 'mana_plan' are heuristic checks to verify, not verdicts.",
  scope: "read",
  readOnly: true,
  pagesItself: true,
  input: z.object({
    deckId: z.number().int().positive().describe("Deck id from list_decks."),
    includeText: z
      .boolean()
      .default(false)
      .describe(
        "Include oracle rules text (off by default; set true the first time you pull a deck).",
      ),
    include: z
      .array(
        z.enum([
          "facts",
          "signals",
          "mana_plan",
          "primer",
          "notes",
          "text",
          "short",
          "owners",
          "prices",
          "ids",
          "tokens",
          "odds",
          "sources",
          "list",
          "formatRules",
          "legality",
        ]),
      )
      .optional()
      .describe(
        "Optional extra sections: 'facts', 'signals', 'mana_plan', 'primer', 'notes', 'text', 'short', 'owners', 'prices', 'ids', 'tokens', 'odds', 'sources', 'list', 'formatRules', 'legality'.",
      ),
    primerSection: z
      .string()
      .min(1)
      .max(80)
      .optional()
      .describe(
        "Return only this ## primer section without the card list (or 'all' for the full primer alone).",
      ),
    view: z
      .enum(["compact", "full"])
      .default("compact")
      .describe("Response shape: 'compact' (default) or 'full'."),
    cards: z
      .array(z.string().min(1))
      .max(20)
      .optional()
      .describe("Inspect full detail for specific card names in this deck."),
    boards: z
      .array(z.enum(["main", "side", "commander", "maybe"]))
      .optional()
      .describe("Optional board filter (e.g. ['main', 'maybe'])."),
    cursor: z.number().int().min(0).optional().describe("Pagination cursor from previous `next`."),
  }),
  async call(capabilities, actor, input) {
    const { deckId } = input;
    const asked = { ...input, include: input.include ?? [] };
    const primerOnly = input.primerSection !== undefined;
    const wants = (name: (typeof asked.include)[number]) =>
      !primerOnly && asked.include.includes(name);
    // The commander's chance to be cast by each turn belongs on the first page of every deck view
    // (about 0.2 s; a deck with no commander, or too few cards, simply has none).
    const wantsCast = !primerOnly && input.cards === undefined && (input.cursor ?? 0) === 0;
    // Load the deck once, then hand its view (and profile, when loaded) to the follow-up analyses
    // so get_deck doesn't repeat the full deckView query.
    const overview = await capabilities.deckOverview(actor, {
      deckId,
      parts: overviewPartsFor(asked),
    });
    if (!overview.ok) return overview;
    const loadedProfile =
      overview.value.profile !== undefined ? (overview.value.profile?.profile ?? null) : undefined;
    const [signals, manaPlan, commanderCast, facts] = await Promise.all([
      wants("signals")
        ? capabilities.deckSignals({ userId: actor.userId, deckId, minimumCards: 1 })
        : undefined,
      wants("mana_plan") ? capabilities.deckManaPlan({ userId: actor.userId, deckId }) : undefined,
      wantsCast
        ? capabilities.drawSample.castCurves({
            userId: actor.userId,
            deckId,
            cards: ["commander"],
            onTheDraw: false,
            lastTurn: 10,
            runs: 2000,
            view: overview.value.view,
            ...(loadedProfile !== undefined ? { profile: loadedProfile } : {}),
          })
        : undefined,
      wants("facts")
        ? capabilities.deckFacts({ view: overview.value.view, includeMaybe: false })
        : undefined,
    ]);
    return ok({
      overview: overview.value,
      ...(facts?.ok ? { facts: facts.value } : {}),
      ...(signals?.ok ? { signals: signals.value } : {}),
      ...(manaPlan?.ok ? { manaPlan: manaPlan.value } : {}),
      ...(commanderCast?.ok ? { commanderCast: commanderCast.value } : {}),
    });
  },
  present: (answer, { input }) =>
    presentGetDeck(answer, { ...input, include: input.include ?? [] }),
  describeError: (error, { input }) => deckToolError(error, input.deckId),
});
