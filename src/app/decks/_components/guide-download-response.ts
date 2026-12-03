import {
  renderGuideHtml,
  renderGuideMarkdown,
  safeGuideFileName,
  type GuideDocument,
  type GuideFormat,
  type RenderedGuidePdf,
} from "@/modules/decks";
import { assertNever } from "@/shared/kernel";

/** Builds a download HTTP response for Markdown, standalone HTML, or bookmarked PDF. */
export function guideTextResponse(document: GuideDocument, format: Exclude<GuideFormat, "pdf">) {
  const fileName = safeGuideFileName(document.deckName, format);
  switch (format) {
    case "md":
      return new Response(renderGuideMarkdown(document), {
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Cache-Control": "private, no-store",
        },
      });
    case "html":
      return new Response(renderGuideHtml(document), {
        headers: {
          "Content-Type": "text/html; charset=utf-8",
          "Content-Disposition": `attachment; filename="${fileName}"`,
          "Cache-Control": "private, no-store",
        },
      });
    default:
      return assertNever(format);
  }
}

export function guidePdfResponse(rendered: RenderedGuidePdf) {
  return new Response(new Uint8Array(rendered.bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${rendered.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
