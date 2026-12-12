// Pluggable pre-game table disclosure analyzer, capped at <= 120 words (design doc 80 §4.3 #7).
import { isPlayed } from "@/modules/decks/core/client";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export const MAX_TABLE_NOTES_WORDS = 120;

export type TableNotesAnalysis = Readonly<{
  /** Short, ready-to-read-aloud pre-game summary (<= 120 words). */
  disclosure: string;
  wordCount: number;
}>;

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed === "" ? 0 : trimmed.split(/\s+/).length;
}

function capWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/);
  if (words.length <= maxWords) return text.trim();
  return `${words.slice(0, maxWords - 1).join(" ")}…`;
}

/** Pluggable `table_notes` analyzer for `get_deck include: ['table_notes']`. */
export const tableNotesAnalyzer: DeckAnalyzer<"table_notes", TableNotesAnalysis> = {
  name: "table_notes",
  kind: "heuristic",
  requires: { features: true, combos: true },
  analyze(context: DeckAnalysisContext): TableNotesAnalysis {
    const { overview, profile } = context;
    const lines = overview.view.lines.filter((line) => isPlayed(line.board));
    const features = context.featuresByOracleId;

    const parts: string[] = [];

    // 1. Bracket & Game Changers
    const bracket = overview.bracket;
    if (bracket !== null) {
      const targetPart = bracket.target !== null ? ` (target ${bracket.target})` : "";
      const gameChangers = lines.filter((line) => line.isGameChanger).map((line) => line.name);
      const gcPart =
        gameChangers.length > 0
          ? `Game Changers (${gameChangers.length}): ${gameChangers.slice(0, 4).join(", ")}.`
          : "No Game Changers.";
      parts.push(`Bracket ${bracket.estimate.floor}${targetPart}. ${gcPart}`);
    }

    // 2. Combos (Spellbook N-card + 2-card + declared combos, deduplicated)
    const comboStrings: string[] = [];
    const seenComboKeys = new Set<string>();
    const addCombo = (cards: readonly string[]) => {
      const key = [...cards]
        .map((name) => name.trim().toLowerCase())
        .sort()
        .join(" + ");
      if (key === "" || seenComboKeys.has(key)) return;
      seenComboKeys.add(key);
      comboStrings.push(cards.join(" + "));
    };
    for (const combo of context.combos ?? []) {
      addCombo(combo.cards);
    }
    for (const combo of overview.combos ?? []) {
      addCombo(combo.cards);
    }
    for (const declared of profile?.declaredCombos ?? []) {
      const key = declared
        .split("+")
        .map((part) => part.trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join(" + ");
      if (key !== "" && !seenComboKeys.has(key)) {
        seenComboKeys.add(key);
        comboStrings.push(declared);
      }
    }
    if (comboStrings.length > 0) {
      parts.push(`Combos: ${comboStrings.slice(0, 4).join("; ")}.`);
    } else {
      parts.push("No known infinite combos.");
    }

    // 3. Feel-bad & slow-turn cards
    const feelBad: string[] = [];
    const slowTurn: string[] = [];
    const seen = new Set<string>();
    for (const line of lines) {
      if (seen.has(line.oracleId)) continue;
      seen.add(line.oracleId);
      const categories = features?.get(line.oracleId)?.feelBadCategories ?? [];
      if (categories.includes("slow_turn")) {
        slowTurn.push(line.name);
      }
      if (categories.some((category) => category !== "slow_turn")) {
        feelBad.push(line.name);
      }
    }

    if (feelBad.length > 0) {
      parts.push(`Heads-up cards: ${feelBad.slice(0, 5).join(", ")}.`);
    }
    if (slowTurn.length > 0) {
      parts.push(`Slow-turn cards: ${slowTurn.slice(0, 3).join(", ")}.`);
    }

    const disclosure = capWords(parts.join(" "), MAX_TABLE_NOTES_WORDS);
    return {
      disclosure,
      wordCount: countWords(disclosure),
    };
  },
};
