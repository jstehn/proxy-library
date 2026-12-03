import { guideFormatFrom, guideOptionsFrom } from "@/modules/decks";
import { readPage } from "@/server/page-instance";
import {
  guideHtmlResponse,
  guideMarkdownResponse,
  guidePdfResponse,
} from "../../../../decks/_components/guide-download-response";

/** Downloads a public deck's guide as Markdown, standalone HTML, or a bookmarked PDF (design doc 79). */
export async function GET(request: Request, context: RouteContext<"/d/[token]/guide/download">) {
  const { capabilities } = await readPage({ allowVisitors: true });
  const { token } = await context.params;

  const parameters = new URL(request.url).searchParams;
  const options = guideOptionsFrom(parameters);
  const exportFormat = guideFormatFrom(parameters);

  if (exportFormat === "pdf") {
    const rendered = await capabilities.renderPublicDeckGuidePdf(token, options);
    if (!rendered.ok) return new Response("Not found", { status: 404 });
    return guidePdfResponse(rendered.value);
  }
  if (exportFormat === "html") {
    const rendered = await capabilities.renderPublicDeckGuideHtml(token, options);
    if (!rendered.ok) return new Response("Not found", { status: 404 });
    return guideHtmlResponse(rendered.value);
  }

  const loaded = await capabilities.publicDeckGuide(token, options);
  if (!loaded.ok) return new Response("Not found", { status: 404 });
  return guideMarkdownResponse(loaded.value);
}
