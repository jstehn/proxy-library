import Link from "next/link";
import { type TradeView } from "@/modules/trades";
import { LocalTime } from "@/ui/local-time";
import { itemText, STATUS_LABELS } from "./summary";
import { readPage } from "@/server/page-instance";
import { Page } from "@/ui/page";
import { buttonClass } from "@/ui/button";

function TradeLine(props: {
  trade: TradeView;
  sharingReal: ReadonlySet<string>;
  sharingWishlist: ReadonlySet<string>;
}) {
  const { trade } = props;
  const other = trade.yourSide === "proposer" ? trade.recipient : trade.proposer;
  const yours = trade.items.filter((item) => item.from === trade.yourSide);
  const theirs = trade.items.filter((item) => item.from !== trade.yourSide);
  return (
    <li className="flex flex-col gap-0.5 py-3">
      <Link href={`/trades/${trade.id}`} className="font-medium underline">
        {trade.yourSide === "proposer" ? `To ${other.displayName}` : `From ${other.displayName}`}
      </Link>
      {(props.sharingReal.has(other.userId) || props.sharingWishlist.has(other.userId)) && (
        <span className="text-muted flex flex-wrap gap-2 text-xs">
          {props.sharingReal.has(other.userId) && (
            <Link href={`/players/${other.userId}/real`} className="underline">
              {other.displayName}&apos;s real collection
            </Link>
          )}
          {props.sharingWishlist.has(other.userId) && (
            <Link href={`/players/${other.userId}/wishlist`} className="underline">
              {other.displayName}&apos;s wishlist
            </Link>
          )}
        </span>
      )}
      <span className="text-sm">
        You give: {yours.map(itemText).join(", ") || "nothing"} · You get:{" "}
        {theirs.map(itemText).join(", ") || "nothing"}
      </span>
      <span className="text-muted text-xs">
        {STATUS_LABELS[trade.status]} ·{" "}
        <LocalTime iso={trade.decidedAt ?? trade.createdAt} withTime />
        {trade.status === "proposed" && trade.expiresAt !== null && (
          <>
            {" "}
            · expires <LocalTime iso={trade.expiresAt} />
          </>
        )}
      </span>
    </li>
  );
}

export default async function TradesPage() {
  const { actor, reads } = await readPage();

  const [trades, shared, sharedWishes] = await Promise.all([
    reads.trades.tradesFor(actor),
    reads.realCollection.shared(),
    reads.wishlist.shared(),
  ]);
  // Players who share their real collection or wishlist get a link next to their name.
  const sharingReal = new Set(shared.map((player) => player.userId));
  const sharingWishlist = new Set(sharedWishes.map((player) => player.userId));
  const forYou = trades.filter(
    (trade) => trade.status === "proposed" && trade.yourSide === "recipient",
  );
  const forThem = trades.filter(
    (trade) => trade.status === "proposed" && trade.yourSide === "proposer",
  );
  const history = trades.filter((trade) => trade.status !== "proposed");

  const section = (title: string, list: TradeView[], empty: string) => (
    <section className="flex flex-col gap-1">
      <h2 className="font-medium">{title}</h2>
      {list.length === 0 ? (
        <p className="text-muted text-sm">{empty}</p>
      ) : (
        <ul className="divide-border-subtle flex flex-col divide-y">
          {list.map((trade) => (
            <TradeLine
              key={trade.id}
              trade={trade}
              sharingReal={sharingReal}
              sharingWishlist={sharingWishlist}
            />
          ))}
        </ul>
      )}
    </section>
  );

  return (
    <Page spacing="roomy">
      <header className="flex flex-wrap items-center gap-4">
        <h1 className="flex-1 text-2xl font-semibold">Trades</h1>
        <Link href="/trades/new" className={buttonClass()}>
          New trade
        </Link>
      </header>
      {section("Waiting for you", forYou, "Nothing to decide.")}
      {section("Waiting for them", forThem, "No open offers.")}
      {section("History", history, "No trades yet.")}
    </Page>
  );
}
