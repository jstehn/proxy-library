// What the other areas and the module root use of decks/guide (ADR 0029, design doc 79).
export * from "./client";
export {
  makeDeckGuide,
  type RenderedGuideHtml,
  type RenderedGuidePdf,
} from "./application/deck-guide";
export type { GuidePdfRenderer } from "./application/ports";
