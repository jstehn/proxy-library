import { z } from "zod";
import { computeGroupOdds, type CastReport, type GroupOddsReport } from "@/modules/decks";
import { ok, seededRng } from "@/shared/kernel";
import { defineBinding } from "../binding";
import { castTable } from "../present/cast-table";

type GroupCondition = NonNullable<Parameters<typeof computeGroupOdds>[1]["conditions"]>[number];

function parseConditionInput(
  raw: string,
  availableGroups: readonly string[],
  defaultTurn: number,
): GroupCondition | null {
  const trimmed = raw.trim();
  if (trimmed === "") return null;
  let expr = trimmed;
  let byTurn = defaultTurn;
  const turnMatch = /\s+by\s+(?:turn\s*|t)(\d+)\s*$/i.exec(expr);
  if (turnMatch !== null) {
    byTurn = Math.max(1, Math.min(10, Number(turnMatch[1])));
    expr = expr.slice(0, turnMatch.index).trim();
  }
  const byLower = new Map(availableGroups.map((name) => [name.toLowerCase(), name]));
  const parts = expr
    .split(/\s+(?:and|&|\+)\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
  if (parts.length < 2) return null;
  const resolved = parts.map((part) => byLower.get(part.toLowerCase()) ?? part);
  return {
    label: expr,
    groups: resolved,
    byTurn,
  };
}

type SampleHand = Readonly<{
  hand: ReadonlyArray<Readonly<{ name: string; manaCost: string }>>;
  nextDraws: ReadonlyArray<Readonly<{ name: string; manaCost: string }>>;
}>;

type DrawSampleAnswer = Readonly<{
  deckId: number;
  samples: readonly SampleHand[];
  odds: unknown;
  cast?: CastReport;
  groupOdds?: GroupOddsReport;
}>;

export const drawSampleBinding = defineBinding({
  name: "draw_sample",
  title: "Sample opening hands, cast curves, and card-group probabilities",
  description:
    "Deals shuffled opening hands, simulates keepable-hand/land-drop odds, optional cast-by-turn curves (`cast`), and optional named card `groups` + combined AND `conditions` (when `groups` is set, sample hands default to 0 to save tokens).",
  scope: "read",
  readOnly: true,
  input: z.object({
    deckId: z.number().int().positive().describe("Deck id from list_decks."),
    hands: z
      .number()
      .int()
      .min(0)
      .max(5)
      .optional()
      .describe("Opening hands to deal (0-5; defaults to 0 when `groups` is set, else 1)."),
    drawNext: z
      .number()
      .int()
      .min(0)
      .max(15)
      .default(5)
      .describe("Next X cards drawn after the opening 7 (0-15, default 5)."),
    trials: z
      .number()
      .int()
      .min(100)
      .max(5000)
      .default(2000)
      .describe("Simulated games for odds, cast curves, and group conditions (default 2000)."),
    cast: z
      .array(z.string().min(1))
      .min(1)
      .max(5)
      .optional()
      .describe(
        'Card names to give the cast-by-turn curve for; "commander" is the deck commander.',
      ),
    groups: z
      .record(z.string().min(1).max(40), z.array(z.string().min(1)).min(1).max(40))
      .optional()
      .describe(
        'Named card groups for draw odds by turn, e.g. {"cheat engines": ["Goblin Welder"]}.',
      ),
    conditions: z
      .array(z.string().min(1).max(120))
      .max(8)
      .optional()
      .describe(
        'Combined AND conditions across named `groups` by a turn, e.g. ["cheat engines and discard outlets by turn 4"].',
      ),
    onTheDraw: z.boolean().default(false).describe("On the draw (default: on the play)."),
    lastTurn: z.number().int().min(1).max(10).default(10).describe("Last turn (1-10)."),
    seed: z.string().max(64).optional().describe("Optional deterministic RNG seed."),
  }),
  async call(capabilities, actor, input) {
    const hasGroups = input.groups !== undefined && Object.keys(input.groups).length > 0;
    const effectiveHands = input.hands ?? (hasGroups ? 0 : 1);

    let groupOdds: GroupOddsReport | undefined;
    if (hasGroups && input.groups !== undefined) {
      const overview = await capabilities.deckOverview(actor, { deckId: input.deckId });
      if (!overview.ok) return overview;
      const mainCards = overview.value.view.lines
        .filter((line) => line.board === "main")
        .map((line) => ({ name: line.name, quantity: line.quantity }));
      const groupNames = Object.keys(input.groups);
      const parsedConditions = (input.conditions ?? [])
        .map((cond) => parseConditionInput(cond, groupNames, input.lastTurn))
        .filter((cond): cond is GroupCondition => cond !== null);
      groupOdds = computeGroupOdds(
        mainCards,
        {
          groups: input.groups,
          conditions: parsedConditions,
          lastTurn: input.lastTurn,
          onTheDraw: input.onTheDraw,
          trials: input.trials,
        },
        seededRng(input.seed ?? `groups:${input.deckId}`),
      );
      if (effectiveHands === 0 && input.cast === undefined) {
        return ok<DrawSampleAnswer>({
          deckId: input.deckId,
          samples: [],
          odds: null,
          groupOdds,
        });
      }
    }

    const sampled = await capabilities.drawSample.drawSample({
      userId: actor.userId,
      deckId: input.deckId,
      hands: Math.max(1, effectiveHands),
      drawNext: input.drawNext,
      trials: input.trials,
      cast: input.cast,
      onTheDraw: input.onTheDraw,
      lastTurn: input.lastTurn,
      seed: input.seed,
    });
    if (!sampled.ok) return sampled;
    return ok<DrawSampleAnswer>({
      deckId: sampled.value.deckId,
      samples: effectiveHands === 0 ? [] : sampled.value.samples,
      odds: sampled.value.odds,
      ...(sampled.value.cast !== undefined ? { cast: sampled.value.cast } : {}),
      ...(groupOdds !== undefined ? { groupOdds } : {}),
    });
  },
  // A card is "Name {cost}" (a land is just its name): the model knows the card from its name.
  present: (sample) => {
    const short = (card: { name: string; manaCost: string }) =>
      card.manaCost === "" ? card.name : `${card.name} ${card.manaCost}`;
    return {
      deckId: sample.deckId,
      ...(sample.samples.length > 0
        ? {
            samples: sample.samples.map((one) => ({
              hand: one.hand.map(short),
              nextDraws: one.nextDraws.map(short),
            })),
          }
        : {}),
      ...(sample.odds !== null ? { odds: sample.odds } : {}),
      ...(sample.cast ? { cast: castTable(sample.cast) } : {}),
      ...(sample.groupOdds
        ? {
            groups: sample.groupOdds.groups.map((entry) => entry.line),
            ...(sample.groupOdds.conditions.length > 0
              ? { conditions: sample.groupOdds.conditions.map((entry) => entry.line) }
              : {}),
          }
        : {}),
    };
  },
  describeError(failure, { input }) {
    if (failure.kind === "DeckNotFound") {
      return {
        kind: "DeckNotFound",
        message: `Deck ${input.deckId} isn't one of your decks. Call list_decks to see their ids.`,
      };
    }
    if (failure.kind === "CastCardNotInDeck") {
      return {
        kind: "CastCardNotInDeck",
        message: `"${failure.name}" isn't a card in deck ${input.deckId}.`,
      };
    }
    return {
      kind: "DeckTooSmall",
      message: `Deck needs at least ${failure.minimum} main-board cards to draw a sample.`,
    };
  },
});
