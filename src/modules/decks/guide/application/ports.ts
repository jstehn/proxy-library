import type { GuideDocument } from "../domain/build-guide";
import type { GuidePaper } from "../domain/guide-options";

/** Renders a canonical Deck Guide into a bookmarked PDF with embedded mana pips. */
export interface GuidePdfRenderer {
  render(document: GuideDocument, paper: GuidePaper): Promise<Uint8Array>;
}
