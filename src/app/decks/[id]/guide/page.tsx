import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { guideOptionsFrom, renderGuideMarkdown } from "@/modules/decks";
import { readPage } from "@/server/page-instance";
import { ManaStylesheet } from "@/ui/mtg/mana";
import { Page } from "@/ui/page";
import { DeckGuideView } from "../../_components/deck-guide-view";
import { buildGuideCardsByName } from "../../_components/guide-cards";

export async function generateMetadata(props: PageProps<"/decks/[id]/guide">): Promise<Metadata> {
  const { actor, capabilities } = await readPage();
  const deckId = Number((await props.params).id);
  if (!Number.isSafeInteger(deckId) || deckId <= 0) {
    return { title: "Deck guide — Proxy Library" };
  }
  const result = await capabilities.deckGuide(actor, deckId, guideOptionsFrom({}));
  if (!result.ok) return { title: "Deck not found — Proxy Library" };
  return { title: `${result.value.deckName} — Deck Guide` };
}

export default async function DeckGuidePage(props: PageProps<"/decks/[id]/guide">) {
  const { actor, capabilities, reads } = await readPage();
  const { id } = await props.params;
  const deckId = Number(id);
  if (!Number.isSafeInteger(deckId) || deckId <= 0) notFound();

  const options = guideOptionsFrom(await props.searchParams);
  const [result, viewed] = await Promise.all([
    capabilities.deckGuide(actor, deckId, options),
    reads.decks.deckForViewer(actor, deckId),
  ]);
  if (!result.ok) notFound();

  const guide = result.value;
  const markdown = renderGuideMarkdown(guide);
  const cards =
    viewed !== null
      ? await capabilities.printingDetails(viewed.view.lines.map((line) => line.printingId))
      : new Map();
  const cardsByName = viewed !== null ? buildGuideCardsByName(viewed.view.lines, cards) : undefined;

  return (
    <Page width="5xl" spacing="tight">
      <ManaStylesheet />
      <DeckGuideView
        guide={{ ...guide, cardAnchors: Object.fromEntries(guide.cardAnchors) }}
        options={options}
        markdown={markdown}
        basePath={`/decks/${deckId}/guide`}
        downloadPath={`/decks/${deckId}/guide/download`}
        backHref={`/decks/${deckId}`}
        cardsByName={cardsByName}
      />
    </Page>
  );
}
