// Application runner that loads only the data required by requested DeckAnalyzers (design doc 80).
import {
  extractFeatures,
  type CardFeatures,
  type CardSalt,
  type ExternalDataError,
  type SaltLookupService,
  type SaltTop100Snapshot,
} from "@/modules/catalog";
import type { DeckPlan } from "@/modules/decks/core/client";
import type { DeckOverview } from "@/modules/decks/overview";
import {
  createAnalyzerRegistry,
  type AnalyzedCombo,
  type AnalyzerOptions,
  type AnalyzerOutput,
  type AnalyzerRegistry,
} from "../domain/analyzer";
import { buylistAnalyzer } from "../domain/buylist-analyzer";
import { cardAdvantageAnalyzer } from "../domain/card-advantage-analyzer";
import { combatAnalyzer } from "../domain/combat-analyzer";
import { mvProfileAnalyzer } from "../domain/mv-profile-analyzer";
import { rulesNotesAnalyzer } from "../domain/rules-notes-analyzer";
import { saltAnalyzer } from "../domain/salt-analyzer";
import { tableNotesAnalyzer } from "../domain/table-notes-analyzer";

export type RunDeckAnalyzersDependencies = Readonly<{
  registry?: AnalyzerRegistry;
  saltLookup?: SaltLookupService;
}>;

export type RunDeckAnalyzersRequest = Readonly<{
  overview: DeckOverview;
  profile: DeckPlan | null;
  analyzers: readonly string[];
  combos?: readonly AnalyzedCombo[];
  options?: AnalyzerOptions;
}>;

export type RunDeckAnalyzersResult = Readonly<{
  sections: Readonly<Record<string, AnalyzerOutput>>;
  saltByOracleId?: ReadonlyMap<string, CardSalt>;
  errors: readonly ExternalDataError[];
}>;

/** Build the default open-closed registry of all built-in DeckAnalyzers. */
export function makeDefaultAnalyzerRegistry(): AnalyzerRegistry {
  return createAnalyzerRegistry([
    saltAnalyzer,
    buylistAnalyzer,
    mvProfileAnalyzer,
    cardAdvantageAnalyzer,
    combatAnalyzer,
    tableNotesAnalyzer,
    rulesNotesAnalyzer,
  ]);
}

function buildFeaturesMap(overview: DeckOverview): ReadonlyMap<string, CardFeatures> {
  const map = new Map<string, CardFeatures>();
  for (const line of overview.view.lines) {
    if (map.has(line.oracleId)) continue;
    const faceTexts = line.faceTexts ?? [line.text];
    map.set(
      line.oracleId,
      extractFeatures({
        oracleId: line.oracleId,
        faces: faceTexts.map((text) => ({
          name: line.name,
          typeLine: line.typeLine,
          text,
        })),
        producedMana: line.producedMana,
        keywords: line.keywords,
        manaValue: line.manaValue,
      }),
    );
  }
  return map;
}

/** Create the capability function that runs selected DeckAnalyzers with lazy data loading. */
export function makeRunDeckAnalyzers(dependencies: RunDeckAnalyzersDependencies) {
  const registry = dependencies.registry ?? makeDefaultAnalyzerRegistry();
  const { saltLookup } = dependencies;

  async function runDeckAnalyzers(
    request: RunDeckAnalyzersRequest,
  ): Promise<RunDeckAnalyzersResult> {
    const requested = request.analyzers.filter((name) => registry.has(name));
    if (requested.length === 0) {
      return { sections: {}, errors: [] };
    }

    const requirements = registry.requirementsFor(requested);
    const errors: ExternalDataError[] = [];
    let saltByOracleId: ReadonlyMap<string, CardSalt> | undefined;
    let saltTop100: SaltTop100Snapshot | null = null;

    if (requirements.salt && saltLookup !== undefined) {
      const cards = request.overview.view.lines.map((line) => ({
        oracleId: line.oracleId,
        cardName: line.name,
      }));
      const [saltResult, top100Result] = await Promise.all([
        saltLookup.getCardSalts(cards),
        saltLookup.getTop100Salt(),
      ]);
      saltByOracleId = saltResult.salts;
      errors.push(...saltResult.errors);
      saltTop100 = top100Result.snapshot;
      if (top100Result.error !== null) errors.push(top100Result.error);
    }

    const featuresByOracleId = requirements.features
      ? buildFeaturesMap(request.overview)
      : undefined;

    const sections = registry.runSelected(requested, {
      overview: request.overview,
      profile: request.profile,
      featuresByOracleId,
      saltByOracleId,
      saltTop100,
      combos: request.combos ?? request.overview.combos,
      options: request.options,
    });

    return {
      sections,
      ...(saltByOracleId !== undefined ? { saltByOracleId } : {}),
      errors,
    };
  }

  return runDeckAnalyzers;
}
