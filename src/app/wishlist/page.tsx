import Link from "next/link";
import { nextPayday } from "@/modules/wallet";
import {
  totals,
  wishLines,
  type WishLine,
  type WishStatus,
  type WishTarget,
} from "@/modules/wishlist";
import { assertNever, Cents } from "@/shared/kernel";
import { Alert } from "@/ui/form";
import { LocalTime } from "@/ui/local-time";
import { removeWishAction, setWishlistSharingAction } from "./actions";
import { offerLabel } from "./labels";
import { BuyWishForm, EditWishForm, RemoveWishButton, WishArt, WishPrinting } from "./wish-forms";
import { readPage } from "@/server/page-instance";
import { Button } from "@/ui/button";
import { Page } from "@/ui/page";
import { Price } from "@/ui/mtg/price";

// The Wishlist page (design doc 26, section 9): each wish at today's price, how far your money
// is from it, and buying it.

const PREFERENCE_TEXT = { nonfoil: "nonfoil", foil: "foil", cheapest: "either finish" };

function targetText(target: WishTarget): string {
  return target.kind === "anyPrinting"
    ? `Any printing, ${PREFERENCE_TEXT[target.finish]}`
    : `Only this printing, ${target.finish}`;
}

export default async function WishlistPage(props: PageProps<"/wishlist">) {
  const { actor, capabilities, reads } = await readPage();
  const { wallet } = capabilities;
  const [answers, balance, settings, isShared, shared] = await Promise.all([
    reads.wishlist.answers(actor),
    // Also pays any allowance that has come due, as the header does (design doc 03).
    wallet.refreshWallet(actor),
    reads.wallet.economySettings(),
    reads.wishlist.isShared(actor),
    reads.wishlist.shared(),
  ]);
  const others = shared.filter((player) => player.userId !== actor.userId);
  const schedule = { anchor: settings.allowanceAnchor, periodDays: settings.allowancePeriodDays };
  const lines = wishLines(answers, {
    balance,
    allowance: settings.allowance,
    allowancePeriodDays: settings.allowancePeriodDays,
    nextPayday: nextPayday(schedule, capabilities.now()),
  });
  const sum = totals(lines);
  const searchParams = await props.searchParams;
  const bought = typeof searchParams.bought === "string" ? searchParams.bought : null;
  const paid = Number(searchParams.paid);

  return (
    <Page>
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Wishlist</h1>
        <p className="text-muted text-sm">
          Cards you want, at today&apos;s prices. Add one from a card&apos;s page in{" "}
          <Link href="/singles" className="underline">
            Singles
          </Link>
          .
        </p>
        {lines.length > 0 && (
          <p className="text-sm tabular-nums">
            {lines.length} {lines.length === 1 ? "wish" : "wishes"} · everything still missing{" "}
            <strong>
              <Price cents={sum.all} />
            </strong>{" "}
            · you have{" "}
            <strong>
              <Price cents={balance} />
            </strong>
            {sum.affordable > 0 && <> · you can afford {Cents.format(sum.affordable)} of it now</>}
          </p>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
          <form action={setWishlistSharingAction} className="flex items-center gap-2">
            <input type="hidden" name="shared" value={isShared ? "off" : "on"} />
            <Button type="submit" variant="secondary" size="sm">
              {isShared ? "Stop sharing with playgroup" : "Share with playgroup"}
            </Button>
            {isShared && (
              <span className="text-muted text-xs">
                Trading partners can see your wishes (not your target prices).
              </span>
            )}
          </form>
        </div>
        {others.length > 0 && (
          <p className="text-muted text-xs">
            Shared wishlists:{" "}
            {others.map((player, index) => (
              <span key={player.userId}>
                {index > 0 && " · "}
                <Link href={`/players/${player.userId}/wishlist`} className="underline">
                  {player.displayName} ({player.count})
                </Link>
              </span>
            ))}
          </p>
        )}
      </header>

      {bought !== null && Number.isSafeInteger(paid) && (
        <Alert tone="success">
          Bought {bought} for {Cents.format(Cents.of(paid))}. That was every copy you wanted, so
          it&apos;s off your list. It&apos;s in your{" "}
          <Link href="/collection" className="underline">
            collection
          </Link>
          .
        </Alert>
      )}

      {lines.length === 0 ? (
        <p className="border-line text-muted rounded-lg border border-dashed p-6 text-sm">
          Your wishlist is empty. Open any card from{" "}
          <Link href="/singles" className="underline">
            Singles
          </Link>{" "}
          and choose <strong>Add to wishlist</strong>.
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {lines.map((line) => (
            <WishRow key={line.wish.id} line={line} />
          ))}
        </ul>
      )}

      {settings.allowance > 0 && lines.some((line) => line.status.kind === "shortBy") && (
        <p className="text-muted text-xs">
          Paydays assume you spend nothing else and prices stay where they are today.
        </p>
      )}
    </Page>
  );
}

function WishRow(props: { line: WishLine }) {
  const { line } = props;
  const { wish, offer } = line;
  // The card to show and link to: today's offer, or the printing wished for.
  const printingId =
    offer?.printingId ?? (wish.target.kind === "exactPrinting" ? wish.target.printingId : null);
  const highlight = line.atTarget
    ? "border-emerald-400 dark:border-emerald-700"
    : "border-border-subtle";

  return (
    // A grid so the art can be large: on a phone the art sits beside the card's details and the
    // forms take the full width below; from `sm` up the art spans both rows on the left.
    <li
      className={`grid grid-cols-[9rem_minmax(0,1fr)] gap-3 rounded-lg border p-3 sm:grid-cols-[15rem_minmax(0,1fr)] sm:grid-rows-[auto_1fr] sm:gap-x-5 ${highlight}`}
    >
      <WishPrinting printingId={printingId}>
        <WishArt name={line.name} className="sm:row-span-2" />

        <div className="flex min-w-0 flex-col gap-1.5 text-sm">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <h2 className="text-base font-semibold">
              {printingId !== null ? (
                <Link href={`/cards/${printingId}`} className="hover:underline">
                  {line.name}
                </Link>
              ) : (
                line.name
              )}
            </h2>
            <span className="text-muted text-xs tabular-nums">
              own {line.owned} of {wish.quantity}
            </span>
          </div>
          <p className="text-muted text-xs">
            {targetText(wish.target)}
            {wish.note && <> · &ldquo;{wish.note}&rdquo;</>}
          </p>

          {offer !== null && line.missing > 0 && (
            <p className="tabular-nums">
              {offerLabel(offer)} ·{" "}
              <strong>
                <Price cents={offer.price} />
              </strong>{" "}
              each
              <PriceChange cents={line.changeSinceSaved} />
              {wish.targetPrice !== null && (
                <span className={line.atTarget ? "text-success-text" : "text-muted"}>
                  {" "}
                  · target {Cents.format(wish.targetPrice)}
                  {line.atTarget && " ✓"}
                </span>
              )}
            </p>
          )}

          <Status status={line.status} total={line.total} missing={line.missing} />
        </div>

        <div className="col-span-2 flex min-w-0 flex-col gap-3 text-sm sm:col-span-1 sm:col-start-2">
          {line.missing > 0 && line.options.length > 0 && (
            <BuyWishForm
              wishId={wish.id}
              options={line.options}
              missing={line.missing}
              name={line.name}
            />
          )}
          <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
            <EditWishForm wish={wish} />
            <form action={removeWishAction}>
              <input type="hidden" name="wishId" value={wish.id} />
              <RemoveWishButton />
            </form>
          </div>
        </div>
      </WishPrinting>
    </li>
  );
}

function PriceChange(props: { cents: number | null }) {
  if (props.cents === null || props.cents === 0) return null;
  const isDown = props.cents < 0;
  return (
    <span className={isDown ? "text-success-text" : "text-danger-text"}>
      {" "}
      · {isDown ? "▼" : "▲"} {Cents.format(Cents.of(Math.abs(props.cents)))} since you saved it
    </span>
  );
}

function Status(props: { status: WishStatus; total: number | null; missing: number }) {
  const { status } = props;
  const copies = props.missing === 1 ? "" : ` for ${props.missing}`;
  switch (status.kind) {
    case "fulfilled":
      return <p className="text-success-text">✓ You own this. Remove it when you&apos;re done.</p>;
    case "notForSale":
      return (
        <p className="text-muted">
          Not for sale: no printing that fits is in an enabled set with a price.
        </p>
      );
    case "affordable":
      return (
        <p className="text-success-text">
          You can afford this
          {props.total !== null && copies && ` (${Cents.format(Cents.of(props.total))}${copies})`}.
        </p>
      );
    case "shortBy":
      return (
        <p className="text-warning-text">
          {Cents.format(status.shortfall)} short
          {copies && ` (${Cents.format(Cents.of(props.total ?? 0))}${copies})`}
          {status.paydays !== null && (
            <>
              : about {status.paydays.count} {status.paydays.count === 1 ? "payday" : "paydays"} (
              <LocalTime iso={status.paydays.date.toISOString()} />)
            </>
          )}
          .
        </p>
      );
    default:
      return assertNever(status);
  }
}
