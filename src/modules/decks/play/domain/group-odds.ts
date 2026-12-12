// Named card group probabilities & combined AND conditions for draw_sample (design doc 80 §4.3 #10).
import type { Rng } from "@/shared/kernel";
import { hypergeometricAtLeast } from "./draws";

export type GroupCondition = Readonly<{
  label: string;
  groups: readonly string[];
  byTurn: number;
}>;

export type GroupOddsRequest = Readonly<{
  groups: Readonly<Record<string, readonly string[]>>;
  conditions?: readonly GroupCondition[];
  lastTurn: number;
  onTheDraw: boolean;
  trials: number;
}>;

export type GroupOddsEntry = Readonly<{
  name: string;
  copiesInDeck: number;
  /** Space-separated rounded whole-number % by turn, e.g. "T1:26 T2:29 T3:32 T4:35". */
  line: string;
  byTurnPct: readonly number[];
}>;

export type ConditionOddsEntry = Readonly<{
  label: string;
  byTurn: number;
  chancePct: number;
  line: string;
}>;

export type GroupOddsReport = Readonly<{
  librarySize: number;
  onTheDraw: boolean;
  groups: readonly GroupOddsEntry[];
  conditions: readonly ConditionOddsEntry[];
}>;

function cardsSeenByTurn(turn: number, onTheDraw: boolean): number {
  return 7 + (turn - 1) + (onTheDraw ? 1 : 0);
}

/**
 * Compute per-group draw probabilities (exact hypergeometric) and combined AND condition
 * probabilities (seeded Monte Carlo, handling overlapping group membership accurately).
 */
export function computeGroupOdds(
  mainDeckCards: ReadonlyArray<Readonly<{ name: string; quantity: number }>>,
  request: GroupOddsRequest,
  rng: Rng,
): GroupOddsReport {
  const expanded: string[] = [];
  for (const card of mainDeckCards) {
    const lower = card.name.trim().toLowerCase();
    for (let copy = 0; copy < card.quantity; copy += 1) {
      expanded.push(lower);
    }
  }
  const librarySize = expanded.length;
  const lastTurn = Math.max(1, Math.min(10, request.lastTurn));

  const groupSets = new Map<string, ReadonlySet<string>>();
  const groups: GroupOddsEntry[] = [];

  for (const [groupName, cardNames] of Object.entries(request.groups)) {
    const memberSet = new Set(cardNames.map((name) => name.trim().toLowerCase()).filter(Boolean));
    groupSets.set(groupName.trim().toLowerCase(), memberSet);
    const copiesInDeck = expanded.filter((card) => memberSet.has(card)).length;

    const byTurnPct: number[] = [];
    const tokens: string[] = [];
    for (let turn = 1; turn <= lastTurn; turn += 1) {
      const seen = cardsSeenByTurn(turn, request.onTheDraw);
      const pct = Math.round(hypergeometricAtLeast(librarySize, copiesInDeck, seen, 1) * 100);
      byTurnPct.push(pct);
      tokens.push(`T${turn}:${pct}`);
    }
    groups.push({
      name: groupName,
      copiesInDeck,
      line: `${groupName} (${copiesInDeck}): ${tokens.join(" ")}`,
      byTurnPct,
    });
  }

  const conditions: ConditionOddsEntry[] = [];
  const requestedConditions = request.conditions ?? [];
  if (requestedConditions.length > 0 && librarySize > 0) {
    const trials = Math.max(100, request.trials);
    const maxDraw = Math.min(
      librarySize,
      Math.max(...requestedConditions.map((c) => cardsSeenByTurn(c.byTurn, request.onTheDraw))),
    );
    const hits = new Array<number>(requestedConditions.length).fill(0);
    const deck = [...expanded];

    for (let trial = 0; trial < trials; trial += 1) {
      // Partial Fisher-Yates shuffle for only the top `maxDraw` cards.
      for (let slot = 0; slot < maxDraw; slot += 1) {
        const pick = slot + Math.floor(rng.next() * (librarySize - slot));
        const temp = deck[slot];
        deck[slot] = deck[pick];
        deck[pick] = temp;
      }

      for (let index = 0; index < requestedConditions.length; index += 1) {
        const condition = requestedConditions[index];
        const drawCount = Math.min(
          librarySize,
          cardsSeenByTurn(condition.byTurn, request.onTheDraw),
        );
        let allMet = true;
        for (const groupName of condition.groups) {
          const memberSet = groupSets.get(groupName.trim().toLowerCase());
          if (!memberSet || memberSet.size === 0) {
            allMet = false;
            break;
          }
          let foundInDraw = false;
          for (let cardIndex = 0; cardIndex < drawCount; cardIndex += 1) {
            if (memberSet.has(deck[cardIndex])) {
              foundInDraw = true;
              break;
            }
          }
          if (!foundInDraw) {
            allMet = false;
            break;
          }
        }
        if (allMet) hits[index] += 1;
      }
    }

    for (let index = 0; index < requestedConditions.length; index += 1) {
      const condition = requestedConditions[index];
      const chancePct = Math.round((hits[index] / trials) * 100);
      conditions.push({
        label: condition.label,
        byTurn: condition.byTurn,
        chancePct,
        line: `${condition.label} (by T${condition.byTurn}): ${chancePct}%`,
      });
    }
  }

  return {
    librarySize,
    onTheDraw: request.onTheDraw,
    groups,
    conditions,
  };
}
