import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { guideOptionsFrom, renderGuideMarkdown } from "@/modules/decks";
import { readPage } from "@/server/page-instance";
import { ManaStylesheet } from "@/ui/mtg/mana";
import { Page } from "@/ui/page";
import { DeckGuideView } from "../../_components/deck-guide-view";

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
  const { actor, capabilities } = await readPage();
  const { id } = await props.params;
  const deckId = Number(id);
  if (!Number.isSafeInteger(deckId) || deckId <= 0) notFound();

  const options = guideOptionsFrom(await props.searchParams);
  const result = await capabilities.deckGuide(actor, deckId, options);
  if (!result.ok) notFound();

  const guide = result.value;
  const markdown = renderGuideMarkdown(guide);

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
      />
    </Page>
  );
}
