import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { guideOptionsFrom, renderGuideMarkdown } from "@/modules/decks";
import { readPage } from "@/server/page-instance";
import { ManaStylesheet } from "@/ui/mtg/mana";
import { Page } from "@/ui/page";
import { DeckGuideView } from "../../../decks/_components/deck-guide-view";
import { buildGuideCardsByName } from "../../../decks/_components/guide-cards";

export async function generateMetadata(props: PageProps<"/d/[token]/guide">): Promise<Metadata> {
  const { capabilities } = await readPage({ allowVisitors: true });
  const { token } = await props.params;
  const result = await capabilities.publicDeckGuide(token, guideOptionsFrom({}));
  if (!result.ok) return { title: "Deck not found — Proxy Library" };
  return { title: `${result.value.deckName} — Deck Guide` };
}

export default async function PublicDeckGuidePage(props: PageProps<"/d/[token]/guide">) {
  const { capabilities, reads } = await readPage({ allowVisitors: true });
  const { token } = await props.params;
  const options = guideOptionsFrom(await props.searchParams);
  const [result, found] = await Promise.all([
    capabilities.publicDeckGuide(token, options),
    reads.decks.publicDeck(token),
  ]);
  if (!result.ok) notFound();

  const guide = result.value;
  const markdown = renderGuideMarkdown(guide);
  const cards =
    found !== null
      ? await capabilities.printingDetails(found.view.lines.map((line) => line.printingId))
      : new Map();
  const cardsByName = found !== null ? buildGuideCardsByName(found.view.lines, cards) : undefined;

  return (
    <Page width="5xl" spacing="tight">
      <ManaStylesheet />
      <DeckGuideView
        guide={{ ...guide, cardAnchors: Object.fromEntries(guide.cardAnchors) }}
        options={options}
        markdown={markdown}
        basePath={`/d/${token}/guide`}
        downloadPath={`/d/${token}/guide/download`}
        backHref={`/d/${token}`}
        cardsByName={cardsByName}
      />
    </Page>
  );
}
