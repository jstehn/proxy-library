import type { GuidePdfRenderer } from "../application/ports";
import type { GuideDocument } from "../domain/build-guide";
import type { GuidePaper } from "../domain/guide-options";

/** Fake PDF renderer for use-case tests: records calls and returns stub PDF bytes. */
export function inMemoryGuidePdfRenderer(): GuidePdfRenderer & {
  calls: { document: GuideDocument; paper: GuidePaper }[];
} {
  const calls: { document: GuideDocument; paper: GuidePaper }[] = [];
  return {
    calls,
    async render(document: GuideDocument, paper: GuidePaper): Promise<Uint8Array> {
      calls.push({ document, paper });
      return new TextEncoder().encode(`%PDF-1.7\n% ${document.deckName} (${paper})\n`);
    },
  };
}
