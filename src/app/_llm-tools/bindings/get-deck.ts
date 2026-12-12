import { z } from "zod";
import { ok } from "@/shared/kernel";
import { defineBinding } from "../binding";
import { deckRevisionStore, diffDeckRevisions, snapshotDeckLines } from "../deck-revisions";
import { overviewPartsFor, presentGetDeck, type GetDeckAnswer } from "../present/get-deck";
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
          "salt",
          "buylist",
          "mv_profile",
          "card_advantage",
          "combat",
          "table_notes",
          "rules_notes",
        ]),
      )
      .optional()
      .describe(
        "Optional extra sections (e.g. 'facts', 'signals', 'mana_plan', 'salt', 'buylist', 'mv_profile', 'card_advantage', 'combat', 'table_notes', 'rules_notes', 'primer', 'notes'). Call get_help(topic='analyzers') for details.",
      ),
    includeNames: z
      .boolean()
      .default(false)
      .describe(
        "Include per-bucket card name lists in summary analyzers like card_advantage/salt.",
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
    ifNoneMatch: z
      .string()
      .min(1)
      .max(128)
      .optional()
      .describe(
        "Deck fingerprint from an earlier get_deck; returns { unchanged: true } if unchanged.",
      ),
    sinceFingerprint: z
      .string()
      .min(1)
      .max(128)
      .optional()
      .describe(
        "Earlier deck fingerprint; returns only added/removed/changed cards since that version (or { unchanged: true } if unchanged).",
      ),
    fields: z
      .array(z.string().min(1).max(40))
      .max(20)
      .optional()
      .describe("Project cards to only these fields (e.g. ['name', 'mv', 'salt'])."),
    knownCards: z
      .array(z.string().min(1))
      .max(200)
      .optional()
      .describe("Card names already seen in this session; suppresses repeated oracle text."),
    force: z
      .boolean()
      .default(false)
      .describe("When true, ignore knownCards and always return full oracle text."),
    cursor: z.number().int().min(0).optional().describe("Pagination cursor from previous `next`."),
  }),
  async call(capabilities, actor, input) {
    const { deckId } = input;
    const asked = { ...input, include: input.include ?? [] };
    const primerOnly = input.primerSection !== undefined;
    const wants = (name: (typeof asked.include)[number]) =>
      !primerOnly && asked.include.includes(name);
    // Load the deck once (plus N-card Spellbook combos in parallel if table_notes was requested).
    const [overview, spellbookCombos] = await Promise.all([
      capabilities.deckOverview(actor, {
        deckId,
        parts: overviewPartsFor(asked),
      }),
      wants("table_notes") && capabilities.deckCombos !== undefined
        ? capabilities.deckCombos.combosForDeck({
            userId: actor.userId,
            deckId,
            includeMaybe: false,
            limit: 20,
            offset: 0,
          })
        : undefined,
    ]);
    if (!overview.ok) return overview;

    const previousRevision =
      input.sinceFingerprint !== undefined
        ? deckRevisionStore.get(actor.userId, deckId, input.sinceFingerprint)
        : undefined;
    deckRevisionStore.record(
      actor.userId,
      deckId,
      overview.value.fingerprint,
      overview.value.view.lines,
    );

    if (
      (input.ifNoneMatch !== undefined && overview.value.fingerprint === input.ifNoneMatch) ||
      (input.sinceFingerprint !== undefined &&
        overview.value.fingerprint === input.sinceFingerprint)
    ) {
      return ok<GetDeckAnswer>({ unchanged: true });
    }

    const revisionDiff =
      previousRevision !== undefined
        ? diffDeckRevisions(
            previousRevision,
            snapshotDeckLines(overview.value.fingerprint, overview.value.view.lines),
          )
        : undefined;
    const sinceFingerprintNotFound =
      input.sinceFingerprint !== undefined && previousRevision === undefined;

    const fullCombos =
      spellbookCombos?.ok === true
        ? spellbookCombos.value.complete.map((combo) => ({
            id: combo.id,
            cards: combo.uses,
            produces: combo.produces,
          }))
        : undefined;

    // The commander's chance to be cast by each turn belongs on the first page of every deck view
    // (about 0.2 s; a deck with no commander, or too few cards, simply has none).
    const wantsCast =
      !primerOnly &&
      revisionDiff === undefined &&
      input.cards === undefined &&
      (input.fields === undefined || input.fields.length === 0) &&
      (input.cursor ?? 0) === 0;
    const loadedProfile =
      overview.value.profile !== undefined ? (overview.value.profile?.profile ?? null) : undefined;
    const [signals, manaPlan, commanderCast, facts, analysisResult, fieldSalts] = await Promise.all(
      [
        wants("signals")
          ? capabilities.deckSignals({ userId: actor.userId, deckId, minimumCards: 1 })
          : undefined,
        wants("mana_plan")
          ? capabilities.deckManaPlan({ userId: actor.userId, deckId })
          : undefined,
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
        !primerOnly && asked.include.length > 0 && capabilities.deckAnalyzers !== undefined
          ? capabilities.deckAnalyzers({
              overview: overview.value,
              profile: loadedProfile ?? null,
              analyzers: asked.include,
              ...(fullCombos !== undefined ? { combos: fullCombos } : {}),
              options: { cursor: input.cursor, includeNames: input.includeNames },
            })
          : undefined,
        !primerOnly &&
        input.fields !== undefined &&
        input.fields.includes("salt") &&
        !asked.include.includes("salt") &&
        capabilities.saltLookup !== undefined
          ? capabilities.saltLookup.getCardSalts(
              overview.value.view.lines.map((line) => ({
                oracleId: line.oracleId,
                cardName: line.name,
              })),
            )
          : undefined,
      ],
    );
    const saltMapSource = analysisResult?.saltByOracleId ?? fieldSalts?.salts;
    const saltByOracleId =
      saltMapSource !== undefined
        ? new Map([...saltMapSource.entries()].map(([id, entry]) => [id, entry.salt]))
        : undefined;
    return ok<GetDeckAnswer>({
      overview: overview.value,
      ...(revisionDiff !== undefined ? { revisionDiff } : {}),
      ...(sinceFingerprintNotFound ? { sinceFingerprintNotFound: true } : {}),
      ...(facts?.ok ? { facts: facts.value } : {}),
      ...(signals?.ok ? { signals: signals.value } : {}),
      ...(manaPlan?.ok ? { manaPlan: manaPlan.value } : {}),
      ...(commanderCast?.ok ? { commanderCast: commanderCast.value } : {}),
      ...(saltByOracleId !== undefined && saltByOracleId.size > 0 ? { saltByOracleId } : {}),
      ...(analysisResult !== undefined && Object.keys(analysisResult.sections).length > 0
        ? { analyzers: analysisResult.sections }
        : {}),
    });
  },
  present: (answer, { input }) =>
    presentGetDeck(answer, {
      ...input,
      include: input.include ?? [],
      knownCards: input.force ? undefined : input.knownCards,
    }),
  describeError: (error, { input }) => deckToolError(error, input.deckId),
});
