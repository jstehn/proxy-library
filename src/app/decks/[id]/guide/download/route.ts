import { guideFormatFrom, guideOptionsFrom } from "@/modules/decks";
import { readPage } from "@/server/page-instance";
import {
  guideHtmlResponse,
  guideMarkdownResponse,
  guidePdfResponse,
} from "../../../_components/guide-download-response";

/** Downloads the deck guide as Markdown, standalone HTML, or a bookmarked PDF (design doc 79). */
export async function GET(request: Request, context: RouteContext<"/decks/[id]/guide/download">) {
  const { actor, capabilities } = await readPage();
  const deckId = Number((await context.params).id);
  if (!Number.isSafeInteger(deckId) || deckId <= 0) {
    return new Response("Not found", { status: 404 });
  }

  const parameters = new URL(request.url).searchParams;
  const options = guideOptionsFrom(parameters);
  const exportFormat = guideFormatFrom(parameters);

  if (exportFormat === "pdf") {
    const rendered = await capabilities.renderDeckGuidePdf(actor, deckId, options);
    if (!rendered.ok) return new Response("Not found", { status: 404 });
    return guidePdfResponse(rendered.value);
  }
  if (exportFormat === "html") {
    const rendered = await capabilities.renderDeckGuideHtml(actor, deckId, options);
    if (!rendered.ok) return new Response("Not found", { status: 404 });
    return guideHtmlResponse(rendered.value);
  }

  const loaded = await capabilities.deckGuide(actor, deckId, options);
  if (!loaded.ok) return new Response("Not found", { status: 404 });
  return guideMarkdownResponse(loaded.value);
}
