// Pluggable Voltron & combat readiness analyzer (design doc 80 §4.3 #6).
import { isPlayed } from "@/modules/decks/core/client";
import type { DeckAnalysisContext, DeckAnalyzer } from "./analyzer";

export type CombatBucket = Readonly<{
  count: number;
  cards: readonly string[];
}>;

export type CombatAnalysis = Readonly<{
  evasion: CombatBucket;
  haste: CombatBucket;
  protection: CombatBucket;
  antiSynergies: readonly string[];
}>;

/** Pluggable `combat` analyzer for `get_deck include: ['combat']`. */
export const combatAnalyzer: DeckAnalyzer<"combat", CombatAnalysis> = {
  name: "combat",
  kind: "heuristic",
  requires: { features: true },
  analyze(context: DeckAnalysisContext): CombatAnalysis {
    const lines = context.overview.view.lines.filter((line) => isPlayed(line.board));
    const features = context.featuresByOracleId;

    const evasion: string[] = [];
    const haste: string[] = [];
    const protection: string[] = [];
    const shroudSources: string[] = [];
    const equipmentCards: string[] = [];

    const seen = new Set<string>();
    for (const line of lines) {
      if (seen.has(line.oracleId)) continue;
      seen.add(line.oracleId);
      const profile = features?.get(line.oracleId)?.combatProfile;
      if (!profile) continue;

      if (profile.evasion.length > 0) evasion.push(line.name);
      if (profile.grantsHaste) haste.push(line.name);
      if (profile.protection.length > 0) protection.push(line.name);
      if (profile.grantsShroud) shroudSources.push(line.name);
      if (profile.isEquipment) equipmentCards.push(line.name);
    }

    const antiSynergies: string[] = [];
    for (const shroudCard of shroudSources) {
      const otherEquipment = equipmentCards.filter((name) => name !== shroudCard);
      if (otherEquipment.length > 0) {
        const sample = otherEquipment.slice(0, 3).join(", ");
        const extra = otherEquipment.length > 3 ? ` (+${otherEquipment.length - 3} more)` : "";
        antiSynergies.push(
          `${shroudCard} grants shroud, which prevents equipping other gear (${sample}${extra}) onto the same creature.`,
        );
      }
    }

    return {
      evasion: { count: evasion.length, cards: evasion },
      haste: { count: haste.length, cards: haste },
      protection: { count: protection.length, cards: protection },
      antiSynergies,
    };
  },
};
