// Pluggable deck analyzers (design doc 80).
export {
  buylistAnalyzer,
  computeBuylistDelta,
  type BuylistPreviewDelta,
} from "./domain/buylist-analyzer";
export { computeSaltDelta, type SaltPreviewDelta } from "./domain/salt-analyzer";
export { checkDeckFreshness, type DeckFreshnessReport } from "./domain/freshness";
export { makeRunDeckAnalyzers } from "./application/run-analyzers";
