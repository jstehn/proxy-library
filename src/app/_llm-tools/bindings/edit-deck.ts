import { z } from "zod";
import type { ScryfallRuling } from "@/modules/catalog";
import {
  checkDeckFreshness,
  computeBuylistDelta,
  computeSaltDelta,
  DeckId,
  MAX_HEADING_LENGTH,
  MAX_HEADINGS,
  MAX_NOTE_LENGTH,
  type ApplyPreviewError,
  type BuylistPreviewDelta,
  type DeckFreshnessReport,
  type ReplaceListError,
  type ReplaceReport,
  type SaltPreviewDelta,
  type SaveChangesError,
  type PreviewChangesError,
  type SavedChanges,
  type StoredPreviewResult,
} from "@/modules/decks";
import { err, ok } from "@/shared/kernel";
import { defineBinding } from "../binding";
import {
  presentCastCurves,
  presentChangePreview,
  presentPreviewWarnings,
} from "../present/deck-preview";
import type { ToolError } from "../tool";

const deckIdField = z.number().int().positive().describe("Deck id from list_decks.");

const HEADING_RULE = `A heading starts with a letter, has at most ${MAX_HEADING_LENGTH} characters, and isn't a board or card type name ("Sideboard", "Creatures"). A deck has at most ${MAX_HEADINGS}.`;

type Answer =
  | Readonly<{ kind: "replaced"; deckId: number; report: ReplaceReport }>
  | Readonly<{
      kind: "previewed";
      stored: StoredPreviewResult;
      textByOracleId?: ReadonlyMap<string, string>;
      rulingsByOracleId?: ReadonlyMap<string, readonly ScryfallRuling[]>;
      saltDelta?: SaltPreviewDelta | null;
      buylistDelta?: BuylistPreviewDelta | null;
    }>
  | Readonly<{ kind: "applied"; saved: SavedChanges; freshness?: DeckFreshnessReport | null }>
  | Readonly<{ kind: "saved"; saved: SavedChanges; freshness?: DeckFreshnessReport | null }>;

type Failure =
  | Readonly<{ kind: "InvalidInput"; message: string }>
  | ReplaceListError
  | PreviewChangesError
  | SaveChangesError
  | ApplyPreviewError;

export const editDeckBinding = defineBinding({
  name: "edit_deck",
  title: "Preview/apply deck changes or replace deck list",
  description:
    "Edit a deck's cards via batch `changes` (save=false previews and returns previewId; commit with { deckId, previewId, save: true } for a minimal ack, or pass changes + fingerprint + save: true in one step) OR replace the full `list` with `fingerprint` from get_deck.",
  scope: "decks:write",
  readOnly: false,
  input: z.object({
    deckId: deckIdField,
    changes: z
      .array(
        z.object({
          card: z.string().min(1).describe("Exact English card name or id."),
          quantity: z
            .number()
            .int()
            .min(0)
            .max(100)
            .optional()
            .describe("Target quantity (0 removes)."),
          board: z.enum(["main", "side", "commander", "maybe"]).default("main").describe("Board."),
          note: z
            .string()
            .max(MAX_NOTE_LENGTH)
            .optional()
            .describe(`Card note (up to ${MAX_NOTE_LENGTH} characters; "" clears).`),
          heading: z.string().max(200).optional().describe("Custom heading."),
          tags: z.array(z.string().min(1).max(40)).max(20).optional().describe("Tags."),
          role: z.string().max(120).optional().describe("One-line role."),
          pinned: z.boolean().optional().describe("Pin card."),
        }),
      )
      .min(1)
      .max(100)
      .optional()
      .describe("Batch changes to preview or save."),
    save: z.boolean().default(false).describe("False previews changes; true saves them."),
    curves: z
      .boolean()
      .default(true)
      .describe(
        "Preview only: include the commander's and added cards' chance of being cast by turn 1-10, before and after (simulated; small changes are noise).",
      ),
    textFor: z
      .enum(["added", "all", "none"])
      .default("added")
      .describe("Preview only: include oracle text for 'added' (default), 'all', or 'none'."),
    includeText: z
      .boolean()
      .optional()
      .describe("Optional alias for textFor: true => 'all', false => 'none'."),
    rulings: z
      .boolean()
      .default(false)
      .describe("Preview only: fetch up to 2 recent Scryfall rulings for each added card."),
    knownCards: z
      .array(z.string().min(1))
      .max(200)
      .optional()
      .describe("Card names already seen in this session; suppresses repeated oracle text."),
    force: z
      .boolean()
      .default(false)
      .describe("When true, ignore knownCards and always return full oracle text."),
    includePatches: z
      .boolean()
      .default(false)
      .describe("Saved edits only: include suggested primer patch text for stale card references."),
    previewId: z.string().min(1).optional().describe("Preview id from a prior edit_deck preview."),
    list: z.string().min(1).optional().describe("Full deck list text (for full replacement)."),
    fingerprint: z.string().min(1).optional().describe("Deck fingerprint from get_deck."),
    unnamedPrinting: z
      .enum(["cheapest", "standard"])
      .default("cheapest")
      .describe("Printing choice for unowned lines without a set code."),
  }),
  async call(capabilities, actor, input) {
    const { deckId } = input;
    if (input.list !== undefined) {
      if (!input.fingerprint) {
        return err<Failure>({
          kind: "InvalidInput",
          message: "Provide `fingerprint` from get_deck when replacing `list`.",
        });
      }
      const replaced = await capabilities.deckEdits.replaceList(actor, {
        deckId: DeckId.of(deckId),
        text: input.list,
        fingerprint: input.fingerprint,
        unnamedPrinting: input.unnamedPrinting,
      });
      return replaced.ok
        ? ok<Answer>({ kind: "replaced", deckId, report: replaced.value })
        : replaced;
    }

    const changes = input.changes ?? [];
    if (input.save && input.previewId && changes.length === 0) {
      const applied = await capabilities.deckPreviews.applyPreview(actor, {
        deckId,
        previewId: input.previewId,
        fingerprint: input.fingerprint,
      });
      if (!applied.ok) return applied;
      const afterOverview =
        typeof capabilities.deckOverview === "function"
          ? await capabilities.deckOverview(actor, {
              deckId,
              parts: { profile: true },
            })
          : null;
      const freshness =
        afterOverview !== null && afterOverview.ok
          ? checkDeckFreshness(
              afterOverview.value.view,
              afterOverview.value.profile?.profile ?? null,
              afterOverview.value.profile?.primer ?? null,
              { includePatches: input.includePatches },
            )
          : null;
      return ok<Answer>({ kind: "applied", saved: applied.value, freshness });
    }
    if (changes.length === 0) {
      return err<Failure>({
        kind: "InvalidInput",
        message: "Pass changes (or a previewId with save: true).",
      });
    }
    if (!input.save) {
      const previewed = await capabilities.deckPreviews.previewChanges(actor, {
        deckId,
        changes,
        curves: input.curves,
      });
      if (!previewed.ok) return previewed;

      const { preview } = previewed.value;
      const quantityChanges = preview.changes.filter(
        (change) => change.beforeQuantity !== change.afterQuantity,
      );
      if (quantityChanges.length === 0) {
        return ok<Answer>({ kind: "previewed", stored: previewed.value });
      }

      const effectiveTextFor =
        input.includeText === true ? "all" : input.includeText === false ? "none" : input.textFor;
      const namesForText =
        effectiveTextFor === "none"
          ? []
          : quantityChanges
              .filter(
                (change) =>
                  effectiveTextFor === "all" || change.afterQuantity > change.beforeQuantity,
              )
              .map((change) => change.name);

      const addedNames = quantityChanges
        .filter((change) => change.afterQuantity > change.beforeQuantity)
        .map((change) => change.name);
      const lookupQueries = [...new Set([...namesForText, ...addedNames])].slice(0, 25);

      const [overviewResult, cardLookupResult] = await Promise.all([
        capabilities.deckOverview(actor, { deckId, parts: { profile: true } }),
        lookupQueries.length > 0
          ? capabilities.lookUpCards(actor, {
              queries: lookupQueries,
              includeSets: false,
              includeHistory: false,
              includeStorePrintings: addedNames.length > 0,
              includeOwnedOfPrinting: false,
            })
          : Promise.resolve(null),
      ]);

      const textByOracleId = new Map<string, string>();
      const addedInfoByOracleId = new Map<
        string,
        { ownedGame: number; ownedReal: number; cheapestPriceCents: number | null }
      >();
      const rulingsRequests: Array<{ oracleId: string; scryfallId: string; cardName: string }> = [];
      const addedOracleIds = new Set(
        quantityChanges
          .filter((change) => change.afterQuantity > change.beforeQuantity)
          .map((change) => change.oracleId),
      );
      if (cardLookupResult !== null && cardLookupResult.ok) {
        for (const entry of cardLookupResult.value) {
          if (!entry.found) continue;
          const text = entry.faces
            .map((face) => (face as { text?: string }).text ?? "")
            .filter(Boolean)
            .join("\n//\n");
          if (text !== "") textByOracleId.set(entry.card.oracleId, text);
          const storePrices = entry.printingsForSale.flatMap((printing) =>
            Object.values(printing.prices),
          );
          addedInfoByOracleId.set(entry.card.oracleId, {
            ownedGame: entry.owned.game,
            ownedReal: entry.owned.real,
            cheapestPriceCents: storePrices.length > 0 ? Math.min(...storePrices) : null,
          });
          if (input.rulings && addedOracleIds.has(entry.card.oracleId)) {
            rulingsRequests.push({
              oracleId: entry.card.oracleId,
              scryfallId: entry.card.printingId,
              cardName: entry.card.name,
            });
          }
        }
      }

      const [rulingsResult, saltResult] = await Promise.all([
        rulingsRequests.length > 0 && capabilities.rulingsLookup !== undefined
          ? capabilities.rulingsLookup.getRulingsForCards(rulingsRequests, { maxPerCard: 2 })
          : Promise.resolve(null),
        overviewResult.ok && capabilities.saltLookup !== undefined
          ? capabilities.saltLookup.getCardSalts(
              [
                ...overviewResult.value.view.lines.map((line) => ({
                  oracleId: line.oracleId,
                  cardName: line.name,
                })),
                ...quantityChanges.map((change) => ({
                  oracleId: change.oracleId,
                  cardName: change.name,
                })),
              ],
              { cacheOnly: true },
            )
          : Promise.resolve(null),
      ]);

      let saltDelta: SaltPreviewDelta | null = null;
      let buylistDelta: BuylistPreviewDelta | null = null;
      if (overviewResult.ok) {
        const beforeLines = overviewResult.value.view.lines;
        const usesRealCards = overviewResult.value.view.deck.usesRealCards;
        const updatedExisting = beforeLines
          .map((line) => {
            const match = quantityChanges.find(
              (change) => change.oracleId === line.oracleId && change.board === line.board,
            );
            return match ? { ...line, quantity: match.afterQuantity } : line;
          })
          .filter((line) => line.quantity > 0);
        const existingKeys = new Set(beforeLines.map((line) => `${line.board}:${line.oracleId}`));
        const addedLines = quantityChanges
          .filter(
            (change) =>
              change.afterQuantity > 0 && !existingKeys.has(`${change.board}:${change.oracleId}`),
          )
          .map((change) => {
            const info = addedInfoByOracleId.get(change.oracleId);
            const ownedGame = info?.ownedGame ?? 0;
            const ownedReal = info?.ownedReal ?? 0;
            const owned = usesRealCards ? ownedGame + ownedReal : ownedGame;
            const cheapestPriceCents = info?.cheapestPriceCents ?? null;
            return {
              ...beforeLines[0],
              board: change.board,
              quantity: change.afterQuantity,
              oracleId: change.oracleId,
              name: change.name,
              owned,
              ownedReal,
              priceCents: cheapestPriceCents,
              cheapestPriceCents,
            };
          });
        const afterLines =
          beforeLines.length > 0 ? [...updatedExisting, ...addedLines] : updatedExisting;
        if (saltResult !== null && saltResult.salts.size > 0) {
          saltDelta = computeSaltDelta(beforeLines, afterLines, quantityChanges, saltResult.salts);
        }
        buylistDelta = computeBuylistDelta(
          beforeLines,
          afterLines,
          quantityChanges,
          usesRealCards,
          overviewResult.value.profile?.profile.maxCardPriceCents,
        );
      }

      return ok<Answer>({
        kind: "previewed",
        stored: previewed.value,
        ...(textByOracleId.size > 0 ? { textByOracleId } : {}),
        ...(rulingsResult !== null && rulingsResult.rulingsByOracleId.size > 0
          ? { rulingsByOracleId: rulingsResult.rulingsByOracleId }
          : {}),
        ...(saltDelta !== null ? { saltDelta } : {}),
        ...(buylistDelta !== null ? { buylistDelta } : {}),
      });
    }
    if (!input.fingerprint) {
      return err<Failure>({
        kind: "InvalidInput",
        message:
          "Pass the fingerprint from get_deck or a prior preview (or previewId) when save is true.",
      });
    }
    const saved = await capabilities.deckPreviews.saveChanges(actor, {
      deckId,
      changes,
      fingerprint: input.fingerprint,
    });
    if (!saved.ok) return saved;
    const afterOverview =
      typeof capabilities.deckOverview === "function"
        ? await capabilities.deckOverview(actor, {
            deckId,
            parts: { profile: true },
          })
        : null;
    const freshness =
      afterOverview !== null && afterOverview.ok
        ? checkDeckFreshness(
            afterOverview.value.view,
            afterOverview.value.profile?.profile ?? null,
            afterOverview.value.profile?.primer ?? null,
            { includePatches: input.includePatches },
          )
        : null;
    return ok<Answer>({ kind: "saved", saved: saved.value, freshness });
  },
  present(answer, { input }) {
    if (answer.kind === "replaced") {
      return { deckId: answer.deckId, cards: answer.report.cards };
    }
    if (answer.kind === "previewed") {
      const { preview, warnings, previewId, castCurves } = answer.stored;
      const effectiveTextFor =
        input.includeText === true ? "all" : input.includeText === false ? "none" : input.textFor;
      return {
        ...presentChangePreview(preview, {
          saved: false,
          fingerprint: preview.fingerprint,
          textFor: effectiveTextFor,
          knownCards: input.force ? undefined : input.knownCards,
          textByOracleId: answer.textByOracleId,
          rulingsByOracleId: answer.rulingsByOracleId,
          saltDelta: answer.saltDelta,
          buylistDelta: answer.buylistDelta,
        }),
        ...(warnings.length > 0 ? { warnings: presentPreviewWarnings(warnings) } : {}),
        ...(castCurves !== null ? { castByTurn: presentCastCurves(castCurves) } : {}),
        previewId,
      };
    }
    if (answer.kind === "applied") {
      const { preview, warnings, fingerprint } = answer.saved;
      return {
        saved: true,
        deckId: preview.deck.id,
        fingerprint,
        cardCount: preview.after.stats.cardCount,
        shortTotal: preview.after.shortTotal,
        ...(warnings.length > 0 ? { warnings: presentPreviewWarnings(warnings) } : {}),
        ...(answer.freshness ? { freshness: answer.freshness } : {}),
      };
    }
    const { preview, warnings, fingerprint } = answer.saved;
    return {
      ...presentChangePreview(preview, { saved: true, fingerprint }),
      ...(warnings.length > 0 ? { warnings: presentPreviewWarnings(warnings) } : {}),
      ...(answer.freshness ? { freshness: answer.freshness } : {}),
    };
  },
  describeError(failure, { input }): ToolError {
    const replacing = input.list !== undefined;
    switch (failure.kind) {
      case "InvalidInput":
        return failure;
      case "DeckNotFound":
        return {
          kind: "DeckNotFound",
          message: `Deck ${input.deckId} isn't one of your decks. Call list_decks to see their ids.`,
        };
      case "DeckChanged":
        if (replacing) {
          return {
            kind: "DeckChanged",
            message:
              "The deck changed since your get_deck. Call get_deck again, redo the edit on its new list, and send its new fingerprint.",
          };
        }
        return {
          kind: "DeckChanged",
          message:
            input.previewId !== undefined && (input.changes ?? []).length === 0
              ? "The deck changed since that preview. Preview again without saving."
              : "The deck changed since that fingerprint. Preview again without saving to get the new fingerprint.",
        };
      case "ListTooLong":
        return {
          kind: "ListTooLong",
          message: `A list may have up to ${failure.maximumLines} lines.`,
        };
      case "ListProblems":
        return {
          kind: "ListProblems",
          message: `Nothing was saved. Unreadable lines: ${JSON.stringify(failure.unreadable)}. Cards not found: ${JSON.stringify(failure.notFound)}.`,
        };
      case "PreviewExpired":
        return {
          kind: "PreviewExpired",
          message: "That previewId is missing or expired. Preview the changes again.",
        };
      case "CardsNotFound":
        return {
          kind: "CardNotFound",
          message: `Cards not in the catalog (nothing previewed or saved): ${failure.names.join(", ")}.`,
        };
      case "ChangeNoteInvalid":
        return {
          kind: "NoteInvalid",
          message: `Line note for ${failure.card} must be 1 to ${failure.maximum} characters (or "" to clear).`,
        };
      case "LineNotOnBoard":
        return {
          kind: "QuantityInvalid",
          message: `${failure.card} is not on the ${failure.board} board; pass quantity to add it.`,
        };
      case "QuantityInvalid":
        return { kind: "QuantityInvalid", message: `Use 0 to ${failure.maximum} copies.` };
      case "CardNotFound":
        return {
          kind: "CardNotFound",
          message: `No card named "one of the changed cards" in this catalog. Check the spelling, or find it with search_cards.`,
        };
      case "NoteInvalid":
        return {
          kind: "NoteInvalid",
          message: `Line notes must be 1 to ${failure.maximum} characters (or "" to clear).`,
        };
      case "HeadingInvalid":
        return { kind: "HeadingInvalid", message: HEADING_RULE };
    }
  },
});
