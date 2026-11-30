// The store module's browser-safe public API (ADR 0016): pure domain code for client components.
// Server code imports index.ts instead.
export { payoutPerCopy } from "./domain/singles";
export { BULK_SELL_PRESETS, type BulkSellPresetId, type BulkSellPreview } from "./domain/bulk-sell";
