// Pluggable DeckAnalyzer protocol & open-closed registry (design doc 80 §4.1).
import type { CardFeatures, CardSalt, SaltTop100Snapshot } from "@/modules/catalog";
import type { DeckPlan } from "@/modules/decks/core/client";
import type { DeckOverview } from "@/modules/decks/overview";

export type AnalyzedCombo = Readonly<{
  id: string;
  cards: readonly string[];
  produces?: readonly string[];
}>;

export type AnalyzerKind = "heuristic" | "factual";

/** Required one-line disclaimer prepended to every heuristic analyzer output. */
export const HEURISTIC_NOTE = "Heuristic — verify against oracle rules text.";

export type AnalyzerRequirements = Readonly<{
  salt?: boolean;
  combos?: boolean;
  features?: boolean;
}>;

export type AnalyzerOptions = Readonly<{
  includeNames?: boolean;
  limit?: number;
  cursor?: number;
}>;

export type DeckAnalysisContext = Readonly<{
  overview: DeckOverview;
  profile: DeckPlan | null;
  featuresByOracleId?: ReadonlyMap<string, CardFeatures>;
  saltByOracleId?: ReadonlyMap<string, CardSalt>;
  saltTop100?: SaltTop100Snapshot | null;
  combos?: readonly AnalyzedCombo[];
  options?: AnalyzerOptions;
}>;

export type AnalyzerOutput<Payload = unknown> = Readonly<{
  note?: string;
  data: Payload;
}>;

export interface DeckAnalyzer<Name extends string = string, Payload = unknown> {
  readonly name: Name;
  readonly kind: AnalyzerKind;
  readonly requires?: AnalyzerRequirements;
  analyze(context: DeckAnalysisContext): Payload;
}

export interface AnalyzerRegistry {
  names(): readonly string[];
  has(name: string): boolean;
  get(name: string): DeckAnalyzer | undefined;
  requirementsFor(names: readonly string[]): Required<AnalyzerRequirements>;
  runSelected(
    names: readonly string[],
    context: DeckAnalysisContext,
  ): Readonly<Record<string, AnalyzerOutput>>;
}

/**
 * Create an open-closed registry of named `DeckAnalyzer` instances.
 * New analyzers register by name without modifying existing analyzers.
 */
export function createAnalyzerRegistry(analyzers: readonly DeckAnalyzer[]): AnalyzerRegistry {
  const byName = new Map<string, DeckAnalyzer>();
  for (const analyzer of analyzers) {
    if (byName.has(analyzer.name)) {
      throw new Error(`Duplicate DeckAnalyzer registered: "${analyzer.name}".`);
    }
    byName.set(analyzer.name, analyzer);
  }

  function names(): readonly string[] {
    return [...byName.keys()];
  }

  function has(name: string): boolean {
    return byName.has(name);
  }

  function get(name: string): DeckAnalyzer | undefined {
    return byName.get(name);
  }

  function requirementsFor(requestedNames: readonly string[]): Required<AnalyzerRequirements> {
    let salt = false;
    let combos = false;
    let features = false;
    for (const name of requestedNames) {
      const analyzer = byName.get(name);
      if (analyzer?.requires?.salt) salt = true;
      if (analyzer?.requires?.combos) combos = true;
      if (analyzer?.requires?.features) features = true;
    }
    return { salt, combos, features };
  }

  function runSelected(
    requestedNames: readonly string[],
    context: DeckAnalysisContext,
  ): Readonly<Record<string, AnalyzerOutput>> {
    const results: Record<string, AnalyzerOutput> = {};
    for (const name of requestedNames) {
      const analyzer = byName.get(name);
      if (analyzer === undefined) continue;
      const payload = analyzer.analyze(context);
      results[name] =
        analyzer.kind === "heuristic" ? { note: HEURISTIC_NOTE, data: payload } : { data: payload };
    }
    return results;
  }

  return { names, has, get, requirementsFor, runSelected };
}
