// Pluggable rules-interaction annotations analyzer (design doc 80 §4.3 #8).
import { isPlayed } from "@/modules/decks/core/client";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export type RulesNotesAnalysis = Readonly<{
  /** One line per note, emitted only when the deck actually contains the interacting cards. */
  notes: readonly string[];
}>;

/** Pluggable `rules_notes` analyzer for `get_deck include: ['rules_notes']`. */
export const rulesNotesAnalyzer: DeckAnalyzer<"rules_notes", RulesNotesAnalysis> = {
  name: "rules_notes",
  kind: "heuristic",
  requires: { features: true },
  analyze(context: DeckAnalysisContext): RulesNotesAnalysis {
    const lines = context.overview.view.lines.filter((line) => isPlayed(line.board));
    const commanders = lines.filter((line) => line.board === "commander");
    const features = context.featuresByOracleId;

    const commanderWithActivatedAbility = commanders.find((commander) =>
      commander.text.includes(":"),
    );
    const equipmentCount = lines.filter(
      (line) => features?.get(line.oracleId)?.combatProfile.isEquipment === true,
    ).length;

    const notes: string[] = [];
    const seen = new Set<string>();

    for (const line of lines) {
      if (seen.has(line.oracleId)) continue;
      seen.add(line.oracleId);
      const annotations = features?.get(line.oracleId)?.rulesAnnotations ?? [];

      for (const annotation of annotations) {
        switch (annotation) {
          case "spell_only_cost_reducer":
            if (commanderWithActivatedAbility !== undefined) {
              notes.push(
                `${line.name}: reduces spells you cast, not activated abilities (like ${commanderWithActivatedAbility.name}'s).`,
              );
            }
            break;
          case "token_copy_maker":
            notes.push(
              `${line.name}: token copies keep the original's mana value and still hit the graveyard before ceasing to exist.`,
            );
            break;
          case "strictly_less_mv_target":
            notes.push(
              `${line.name}: target's mana value must be strictly less than the sacrificed artifact's mana value.`,
            );
            break;
          case "same_player_swap":
            notes.push(
              `${line.name}: both targets must belong to the same player's battlefield and graveyard.`,
            );
            break;
          case "exile_after_recursion":
            notes.push(
              `${line.name}: unearth/encore exiles the card afterward, so it won't stay in the graveyard for later recursion.`,
            );
            break;
          case "shroud_blocks_equip":
            if (equipmentCount >= 2) {
              notes.push(
                `${line.name}: shroud stops your own Equip abilities from targeting the equipped creature.`,
              );
            }
            break;
        }
      }
    }

    return { notes };
  },
};
