// Pure, browser-safe exports of decks/guide (ADR 0016, design doc 79).
export {
  guideFormatFrom,
  guideOptionsFrom,
  guideQueryString,
  safeGuideFileName,
  type GuideGrouping,
  type GuideOptions,
  type GuidePaper,
} from "./domain/guide-options";
export {
  formatEstimatedBracket,
  GUIDE_ROLE_LABELS,
  type GuideCardEntry,
  type GuideDocument,
  type GuideSection,
} from "./domain/build-guide";
export { renderGuideMarkdown } from "./domain/render-markdown";
export type { ManaGlyphPath } from "./domain/render-html";
