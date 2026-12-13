import Link from "next/link";
import { UserId } from "@/shared/kernel";
import { readPage } from "@/server/page-instance";
import { Alert } from "@/ui/form";
import { Page } from "@/ui/page";
import { draftHref, readDraft } from "../draft";
import { TradeBuilder } from "./trade-builder";

// The trade builder (design doc 10, section 9). Initial data is loaded on the server; card
// additions, removals, money edits, and collection searches run client-side in `TradeBuilder`
// while keeping the URL in sync via `history.replaceState`.

export default async function NewTradePage(props: PageProps<"/trades/new">) {
  const { actor, capabilities, reads } = await readPage();

  const searchParams = await props.searchParams;
  const draft = readDraft(searchParams);
  const partners = await reads.trades.partners(actor);
  const partner = partners.find((candidate) => candidate.userId === draft.withUserId) ?? null;
  const error = typeof searchParams.error === "string" ? searchParams.error : null;

  if (partner === null) {
    return (
      <Page width="3xl">
        <h1 className="text-2xl font-semibold">New trade</h1>
        <p className="text-muted text-sm">Who do you want to trade with?</p>
        {partners.length === 0 ? (
          <p className="text-muted text-sm">There&apos;s nobody else to trade with yet.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {partners.map((candidate) => (
              <li key={candidate.userId}>
                <Link
                  href={draftHref({ ...draft, withUserId: candidate.userId })}
                  className="underline"
                >
                  {candidate.displayName}
                </Link>{" "}
                <span className="text-muted text-xs">@{candidate.username}</span>
              </li>
            ))}
          </ul>
        )}
      </Page>
    );
  }

  const filterFor = (name: string) => ({
    search: name || undefined,
    sections: "none" as const,
    sort: "name" as const,
    page: 1,
  });
  const [mine, theirs, partnerWishlist] = await Promise.all([
    reads.collection.page(actor, filterFor(draft.mine)),
    reads.collection.pageOfPartner(actor, UserId.of(partner.userId), filterFor(draft.theirs)),
    reads.wishlist.sharedFor(actor, UserId.of(partner.userId)),
  ]);
  const cards = await capabilities.printingDetails([
    ...mine.rows.map((row) => row.printingId),
    ...theirs.rows.map((row) => row.printingId),
    ...draft.give.map((card) => card.printingId),
    ...draft.get.map((card) => card.printingId),
    ...(partnerWishlist?.lines.flatMap((line) => line.viewerOwned.map((copy) => copy.printingId)) ??
      []),
  ]);

  return (
    <Page width="6xl">
      <header>
        <h1 className="text-2xl font-semibold">
          {draft.replaces ? "Counter-offer" : "Trade"} with {partner.displayName}
        </h1>
        <p className="text-muted text-sm">
          Add cards from both collections and any money, then send it. Nothing moves until{" "}
          {partner.displayName} accepts.{" "}
          <Link href="/trades/new" className="underline">
            Choose someone else
          </Link>
        </p>
      </header>
      {error && <Alert tone="error">{error}</Alert>}

      <TradeBuilder
        partner={partner}
        initialDraft={draft}
        initialMine={mine.rows}
        initialTheirs={theirs.rows}
        partnerWishlist={partnerWishlist}
        initialCards={Object.fromEntries(cards)}
      />
    </Page>
  );
}
