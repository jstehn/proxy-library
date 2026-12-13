import Link from "next/link";
import { notFound } from "next/navigation";
import type { PrintingCard } from "@/modules/catalog";
import { readPage } from "@/server/page-instance";
import { KeyruneStylesheet, SetSymbol } from "@/ui/mtg/set-symbol";
import { Page } from "@/ui/page";
import { boosterLabel, styleLabel } from "../../labels";
import { draftPath } from "../../paths";
import { ReplayViewer } from "./_components/replay-viewer";

// Pick-by-pick replay for a finished draft. `reads.drafts.replay` returns null while a draft is
// still open or running so hidden pack information can never be viewed early.

export default async function DraftReplayPage(props: PageProps<"/drafts/[id]/replay">) {
  const { actor, capabilities, reads } = await readPage();
  const draftId = Number((await props.params).id);
  if (!Number.isSafeInteger(draftId) || draftId <= 0) notFound();

  const replay = await reads.drafts.replay(actor, draftId);
  if (replay === null) notFound();

  const printingsMap = await capabilities.printingDetails(replay.printingIds);
  const printings: Record<string, PrintingCard> = {};
  for (const [printingId, card] of printingsMap) {
    printings[printingId] = card;
  }

  return (
    <Page width="6xl" spacing="tight">
      <KeyruneStylesheet />
      <header className="flex flex-col gap-1">
        <Link href={draftPath(replay.id)} className="text-sm underline">
          Back to draft
        </Link>
        <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold">
          <SetSymbol keyruneCode={replay.keyruneCode} />
          {replay.setName} {styleLabel(replay.style)} — Replay
        </h1>
        <p className="text-muted text-sm">
          {replay.style === "cube" ? "15-card packs from a deck" : boosterLabel(replay.boosterType)}{" "}
          · hosted by {replay.hostName} · {replay.seats.length} seats
        </p>
      </header>
      <ReplayViewer replay={replay} printings={printings} />
    </Page>
  );
}
