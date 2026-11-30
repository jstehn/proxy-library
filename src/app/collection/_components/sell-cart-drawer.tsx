"use client";
import Link from "next/link";
import { Cents } from "@/shared/kernel";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Alert } from "@/ui/form";
import type { SellCartItem } from "../actions";

type SellCartDrawerProps = {
  open: boolean;
  onClose: () => void;
  cart: readonly SellCartItem[];
  totalCards: number;
  totalPayoutCents: number;
  notice: { tone: "success" | "error"; text: string } | null;
  pricesChanged: boolean;
  isSelling: boolean;
  isRefreshing: boolean;
  onSetQuantity: (key: string, quantity: number) => void;
  onClear: () => void;
  onConfirmSell: () => void;
  onRefreshPrices: () => void;
};

export function SellCartDrawer(props: SellCartDrawerProps) {
  const {
    open,
    onClose,
    cart,
    totalCards,
    totalPayoutCents,
    notice,
    pricesChanged,
    isSelling,
    isRefreshing,
    onSetQuantity,
    onClear,
    onConfirmSell,
    onRefreshPrices,
  } = props;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Sell cart (${totalCards} ${totalCards === 1 ? "card" : "cards"})`}
      size="lg"
      showCloseButton
    >
      {notice?.tone === "error" && (
        <Alert tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{notice.text}</span>
            {pricesChanged && (
              <Button
                type="button"
                variant="secondary"
                onClick={onRefreshPrices}
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing…" : "Refresh prices"}
              </Button>
            )}
          </div>
        </Alert>
      )}
      <ul className="divide-border-subtle divide-y text-sm">
        {cart.map((item) => {
          const key = `${item.printingId}/${item.finish}`;
          const lineTotal = item.unitPayoutCents * item.quantity;
          return (
            <li key={key} className="flex flex-wrap items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <Link href={`/cards/${item.printingId}`} className="font-medium hover:underline">
                  {item.name}
                </Link>
                <p className="text-muted text-xs">
                  {item.setCode} #{item.collectorNumber}
                  {item.finish !== "nonfoil" && ` · ${item.finish}`} ·{" "}
                  {Cents.format(Cents.of(item.unitPayoutCents))} each · own {item.owned}
                </p>
                {item.deckNote && (
                  <p className="text-xs text-sky-700 dark:text-sky-400">{item.deckNote}</p>
                )}
              </div>
              <div className="border-line flex items-center rounded-md border text-xs">
                <button
                  type="button"
                  onClick={() => onSetQuantity(key, item.quantity - 1)}
                  aria-label={`Decrease quantity for ${item.name}`}
                  className="hover:bg-surface px-2 py-1 font-bold"
                >
                  −
                </button>
                <span className="px-2 tabular-nums">{item.quantity}</span>
                <button
                  type="button"
                  onClick={() => onSetQuantity(key, item.quantity + 1)}
                  disabled={item.quantity >= item.owned}
                  aria-label={`Increase quantity for ${item.name}`}
                  className="hover:bg-surface px-2 py-1 font-bold disabled:opacity-40"
                >
                  +
                </button>
              </div>
              <span className="w-16 text-right font-medium tabular-nums">
                {Cents.format(Cents.of(lineTotal))}
              </span>
              <button
                type="button"
                onClick={() => onSetQuantity(key, 0)}
                aria-label={`Remove ${item.name}`}
                className="text-muted hover:text-danger-text text-xs underline"
              >
                Remove
              </button>
            </li>
          );
        })}
      </ul>
      <div className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-t pt-3">
        <div className="text-sm">
          Total payout:{" "}
          <strong className="tabular-nums">{Cents.format(Cents.of(totalPayoutCents))}</strong>
          <p className="text-muted text-xs">
            These cards leave your collection and the payout is added to your wallet.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="secondary" onClick={onClear}>
            Clear cart
          </Button>
          <Button type="button" onClick={onConfirmSell} disabled={isSelling}>
            {isSelling ? "Selling…" : `Sell all for ${Cents.format(Cents.of(totalPayoutCents))}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
