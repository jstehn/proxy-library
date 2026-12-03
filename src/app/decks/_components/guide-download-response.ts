import {
  renderGuideMarkdown,
  safeGuideFileName,
  type GuideDocument,
  type RenderedGuideHtml,
  type RenderedGuidePdf,
} from "@/modules/decks";

/** Builds a download HTTP response for Markdown, standalone HTML, or bookmarked PDF. */
export function guideMarkdownResponse(document: GuideDocument) {
  const fileName = safeGuideFileName(document.deckName, "md");
  return new Response(renderGuideMarkdown(document), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}

export function guideHtmlResponse(rendered: RenderedGuideHtml) {
  return new Response(rendered.html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Disposition": `attachment; filename="${rendered.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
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
