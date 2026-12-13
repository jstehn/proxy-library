"use client";
import Link from "next/link";
import { useEffect, useReducer, useState } from "react";
import type { PrintingCard } from "@/modules/catalog";
import type { CollectionRow } from "@/modules/collection";
import type { TradingPartner } from "@/modules/trades";
import type { SharedWishlist } from "@/modules/wishlist";
import { Cents } from "@/shared/kernel";
import { Button } from "@/ui/button";
import { Card } from "@/ui/card";
import { EmptyState } from "@/ui/empty-state";
import { Input } from "@/ui/field";
import { Alert } from "@/ui/form";
import { searchTradeCardsAction } from "../actions";
import {
  applyDraftChange,
  draftHref,
  type Draft,
  type DraftCard,
  type DraftSide,
  type SearchSide,
} from "../draft";
import { ProposeForm } from "./draft-controls";

const FINISH_LABEL = { nonfoil: "", foil: " (foil)", etched: " (etched)" } as const;
const SMALL_BUTTON = "rounded border border-line px-2 text-sm leading-6";

export type TradeBuilderProps = Readonly<{
  partner: TradingPartner;
  initialDraft: Draft;
  initialMine: readonly CollectionRow[];
  initialTheirs: readonly CollectionRow[];
  partnerWishlist: SharedWishlist | null;
  initialCards: Readonly<Record<string, PrintingCard>>;
}>;

function cardName(card: DraftCard, cardsById: Readonly<Record<string, PrintingCard>>): string {
  return `${cardsById[card.printingId]?.name ?? "Unknown card"}${FINISH_LABEL[card.finish]}`;
}

function OfferableList(props: {
  rows: readonly CollectionRow[];
  cardsById: Readonly<Record<string, PrintingCard>>;
  draft: Draft;
  side: DraftSide;
  onAdd: (card: Omit<DraftCard, "quantity">) => void;
}) {
  const { draft, side, cardsById, onAdd } = props;
  if (props.rows.length === 0) return <EmptyState>No cards match.</EmptyState>;
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {props.rows.map((row) => {
        const card = { printingId: row.printingId, finish: row.finish };
        const chosen =
          draft[side].find(
            (item) => item.printingId === row.printingId && item.finish === row.finish,
          )?.quantity ?? 0;
        const canAdd = chosen < row.quantity;
        const label = cardName({ ...card, quantity: 1 }, cardsById);
        return (
          <li key={`${row.printingId}/${row.finish}`} className="flex items-center gap-2">
            <span className="flex-1">
              {label}{" "}
              <span className="text-muted text-xs">
                has {row.quantity}
                {row.price !== null && ` · ${Cents.format(Cents.of(row.price))}`}
              </span>
            </span>
            {canAdd && (
              <button
                type="button"
                onClick={() => onAdd(card)}
                aria-label={`Add ${label}`}
                className={SMALL_BUTTON}
              >
                + add
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function ChosenList(props: {
  title: string;
  cardsById: Readonly<Record<string, PrintingCard>>;
  draft: Draft;
  side: DraftSide;
  onRemove: (card: Omit<DraftCard, "quantity">) => void;
}) {
  const { draft, side, cardsById, onRemove } = props;
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">{props.title}</h3>
      {draft[side].length === 0 ? (
        <EmptyState>No cards yet.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-1 text-sm">
          {draft[side].map((card) => {
            const label = cardName(card, cardsById);
            return (
              <li key={`${card.printingId}/${card.finish}`} className="flex items-center gap-2">
                <span className="w-6 text-right tabular-nums">{card.quantity}</span>
                <span className="flex-1">{label}</span>
                <button
                  type="button"
                  onClick={() => onRemove({ printingId: card.printingId, finish: card.finish })}
                  aria-label={`One fewer ${label}`}
                  className={SMALL_BUTTON}
                >
                  −
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function PartnerWishlistSection(props: {
  partner: TradingPartner;
  wishlist: SharedWishlist;
  draft: Draft;
  cardsById: Readonly<Record<string, PrintingCard>>;
  onAdd: (card: Omit<DraftCard, "quantity">) => void;
}) {
  const { partner, wishlist, draft, cardsById, onAdd } = props;
  return (
    <Card as="section" padding="lg" stack>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">Cards {partner.displayName} wants</h2>
        <Link href={`/players/${partner.userId}/wishlist`} className="text-muted text-xs underline">
          Full wishlist
        </Link>
      </div>
      <ul className="flex flex-col gap-2 text-sm">
        {wishlist.lines.map((line) => (
          <li key={line.id} className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {line.quantity}× {line.cardName}
              </span>
              <span className="text-muted text-xs">
                {line.setCode && line.collectorNumber
                  ? `${line.setCode} #${line.collectorNumber}, ${line.finish}`
                  : line.finish === "cheapest"
                    ? "any printing"
                    : `any printing, ${line.finish}`}
              </span>
            </div>
            {line.note !== "" && <p className="text-muted text-xs">{line.note}</p>}
            {line.viewerOwned.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {line.viewerOwned.map((copy) => {
                  const chosen =
                    draft.give.find(
                      (item) => item.printingId === copy.printingId && item.finish === copy.finish,
                    )?.quantity ?? 0;
                  const canAdd = chosen < copy.quantity;
                  const label = cardName({ ...copy, quantity: 1 }, cardsById);
                  return (
                    <span
                      key={`${copy.printingId}/${copy.finish}`}
                      className="flex items-center gap-1.5 text-xs"
                    >
                      <span className="text-success-text">
                        you have {copy.quantity} ({cardsById[copy.printingId]?.setCode ?? ""}
                        {copy.finish === "nonfoil" ? "" : ` ${copy.finish}`})
                      </span>
                      {canAdd && (
                        <button
                          type="button"
                          onClick={() =>
                            onAdd({ printingId: copy.printingId, finish: copy.finish })
                          }
                          aria-label={`Add ${label}`}
                          className={SMALL_BUTTON}
                        >
                          + add
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}

/** Interactive client-side trade builder with URL sync via `history.replaceState`. */
export function TradeBuilder(props: TradeBuilderProps) {
  const { partner, partnerWishlist } = props;
  const [draft, dispatchDraft] = useReducer(applyDraftChange, props.initialDraft);
  const [mineRows, setMineRows] = useState<readonly CollectionRow[]>(props.initialMine);
  const [theirsRows, setTheirsRows] = useState<readonly CollectionRow[]>(props.initialTheirs);
  const [cardsById, setCardsById] = useState<Readonly<Record<string, PrintingCard>>>(
    props.initialCards,
  );
  const [mineQuery, setMineQuery] = useState(props.initialDraft.mine);
  const [theirsQuery, setTheirsQuery] = useState(props.initialDraft.theirs);
  const [searchingSide, setSearchingSide] = useState<SearchSide | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    const nextHref = draftHref(draft);
    const currentHref = `${window.location.pathname}${window.location.search}`;
    if (nextHref !== currentHref) {
      window.history.replaceState(null, "", nextHref);
    }
  }, [draft]);

  async function handleSearch(side: SearchSide, rawQuery: string) {
    const query = rawQuery.trim();
    dispatchDraft({ kind: "setSearch", side, query });
    setSearchingSide(side);
    setSearchError(null);
    try {
      const result = await searchTradeCardsAction({ side, partnerId: partner.userId, query });
      if (side === "mine") {
        setMineRows(result.rows);
      } else {
        setTheirsRows(result.rows);
      }
      setCardsById((previous) => ({ ...previous, ...result.cards }));
    } catch {
      setSearchError("Could not search cards right now. Please try again.");
    } finally {
      setSearchingSide((current) => (current === side ? null : current));
    }
  }

  return (
    <>
      {searchError && <Alert tone="error">{searchError}</Alert>}
      <div className="flex flex-col gap-6 md:flex-row">
        {(["give", "get"] as const).map((side) => {
          const isGive = side === "give";
          const querySide: SearchSide = isGive ? "mine" : "theirs";
          const queryValue = isGive ? mineQuery : theirsQuery;
          const setQueryValue = isGive ? setMineQuery : setTheirsQuery;
          const moneyValue = isGive ? draft.giveMoney : draft.getMoney;
          const rows = isGive ? mineRows : theirsRows;
          const isSearching = searchingSide === querySide;

          return (
            <Card key={side} as="section" padding="lg" stack className="flex-1">
              <h2 className="font-medium">
                {isGive ? "You give" : `${partner.displayName} gives`}
              </h2>
              <ChosenList
                title="Cards"
                cardsById={cardsById}
                draft={draft}
                side={side}
                onRemove={(card) => dispatchDraft({ kind: "adjustCard", side, card, delta: -1 })}
              />
              <form
                onSubmit={(event) => event.preventDefault()}
                className="flex items-center gap-2"
              >
                <label className="flex flex-1 items-center gap-1 text-sm">
                  Money $
                  <Input
                    name={isGive ? "giveMoney" : "getMoney"}
                    value={moneyValue}
                    onChange={(event) =>
                      dispatchDraft({ kind: "setMoney", side, amount: event.target.value })
                    }
                    placeholder="0.00"
                    aria-label={isGive ? "Money you give" : "Money they give"}
                    className="flex-1"
                  />
                </label>
              </form>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleSearch(querySide, queryValue);
                }}
                className="flex items-center gap-2"
              >
                <label className="flex flex-1 items-center gap-1 text-sm">
                  <Input
                    name={querySide}
                    value={queryValue}
                    onChange={(event) => setQueryValue(event.target.value)}
                    placeholder={
                      isGive ? "Search your cards" : `Search ${partner.displayName}'s cards`
                    }
                    aria-label={isGive ? "Search your cards" : "Search their cards"}
                    className="flex-1"
                  />
                </label>
                <Button variant="secondary" type="submit" disabled={isSearching}>
                  {isSearching ? "Searching..." : "Search"}
                </Button>
              </form>
              <OfferableList
                rows={rows}
                cardsById={cardsById}
                draft={draft}
                side={side}
                onAdd={(card) => dispatchDraft({ kind: "adjustCard", side, card, delta: 1 })}
              />
            </Card>
          );
        })}
      </div>

      <ProposeForm draft={draft} isCounter={draft.replaces !== null} />

      {partnerWishlist !== null && partnerWishlist.lines.length > 0 && (
        <PartnerWishlistSection
          partner={partner}
          wishlist={partnerWishlist}
          draft={draft}
          cardsById={cardsById}
          onAdd={(card) => dispatchDraft({ kind: "adjustCard", side: "give", card, delta: 1 })}
        />
      )}
    </>
  );
}
