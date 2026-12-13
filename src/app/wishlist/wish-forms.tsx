"use client";
import Link from "next/link";
import { createContext, useActionState, useContext, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import type { FinishPreference, Offer, Wish } from "@/modules/wishlist";
import type { FormState } from "@/server/form-action";
import { Cents } from "@/shared/kernel";
import { type Finish } from "@/shared/mtg";
import { Alert, SubmitButton } from "@/ui/form";
import {
  addWishAction,
  buyWishAction,
  updateWishAction,
  wishForMaybeboardAction,
  wishForShortCardsAction,
} from "./actions";
import { FINISH_NAMES, offerLabel } from "./labels";
import { Input, Select } from "@/ui/field";
import { CardImage } from "@/ui/mtg/card-image";

// The wishlist's forms (design doc 26, section 9): buying a wish, changing it, and adding one
// from a card's page.

const initialState: FormState = { message: null, tone: null };

const PREFERENCE_OPTIONS: readonly (readonly [FinishPreference, string])[] = [
  ["nonfoil", "Nonfoil"],
  ["foil", "Foil (or etched)"],
  ["cheapest", "Whichever is cheaper"],
];

const offerKey = (offer: Offer) => `${offer.printingId}/${offer.finish}`;

/** The printing a wish row shows: the one picked in its buy menu, so the art previews the choice. */
type ShownPrinting = Readonly<{ printingId: string | null; show: (printingId: string) => void }>;
const ShownPrintingContext = createContext<ShownPrinting | null>(null);

/** Holds the printing a wish row's art shows; starts at today's offer (or the printing wished for). */
export function WishPrinting(props: { printingId: string | null; children: ReactNode }) {
  const [printingId, setPrintingId] = useState(props.printingId);
  return (
    <ShownPrintingContext.Provider value={{ printingId, show: setPrintingId }}>
      {props.children}
    </ShownPrintingContext.Provider>
  );
}

/**
 * The wish row's card art, big enough to read, following the printing chosen in its buy menu.
 * It links to that printing's page. The "normal" image (488 px wide) keeps the text sharp; the
 * small one (146 px) was too soft once the art grew.
 */
export function WishArt(props: { name: string; className?: string }) {
  const printingId = useContext(ShownPrintingContext)?.printingId ?? null;
  const box = "bg-surface-raised block aspect-[146/204] w-full rounded-[4.5%]";
  if (printingId === null) return <div className={`${box} ${props.className ?? ""}`} />;
  return (
    <Link href={`/cards/${printingId}`} className={`self-start ${props.className ?? ""}`}>
      <CardImage
        src={`/api/images/${printingId}/normal/front`}
        alt={props.name}
        width={488}
        height={680}
        loading="lazy"
        className={box}
      />
    </Link>
  );
}

function Numbers(props: {
  max: number;
  name: string;
  label: string;
  value: number;
  onChange?: (value: number) => void;
}) {
  return (
    <Select
      name={props.name}
      aria-label={props.label}
      value={props.value}
      onChange={(event) => props.onChange?.(Number(event.target.value))}
    >
      {Array.from({ length: props.max }, (_, index) => index + 1).map((count) => (
        <option key={count} value={count}>
          {count}
        </option>
      ))}
    </Select>
  );
}

/**
 * Buy the copies still missing: the best offer, or another printing from the menu. The price
 * the page showed goes with the form, so a price rise is refused (rule 7).
 */
export function BuyWishForm(props: {
  wishId: number;
  options: readonly Offer[];
  missing: number;
  name: string;
}) {
  const [state, formAction] = useActionState(buyWishAction, initialState);
  const [chosenKey, setChosenKey] = useState(offerKey(props.options[0]));
  const shownPrinting = useContext(ShownPrintingContext);
  const [quantity, setQuantity] = useState(props.missing);
  // The best offer can change after a purchase or a sync; fall back to it if the choice went.
  const chosen = props.options.find((option) => offerKey(option) === chosenKey) ?? props.options[0];
  const count = Math.min(quantity, props.missing);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="wishId" value={props.wishId} />
      <input type="hidden" name="name" value={props.name} />
      <input type="hidden" name="printingId" value={chosen.printingId} />
      <input type="hidden" name="finish" value={chosen.finish} />
      <input type="hidden" name="expectedUnitPrice" value={chosen.price} />
      <div className="flex flex-wrap items-center gap-2">
        {props.options.length > 1 && (
          <Select
            aria-label={`Which printing of ${props.name} to buy`}
            value={offerKey(chosen)}
            onChange={(event) => {
              setChosenKey(event.target.value);
              const option = props.options.find((each) => offerKey(each) === event.target.value);
              if (option !== undefined) shownPrinting?.show(option.printingId);
            }}
            className="max-w-full"
          >
            {props.options.map((option) => (
              <option key={offerKey(option)} value={offerKey(option)}>
                {offerLabel(option)}: {Cents.format(option.price)}
              </option>
            ))}
          </Select>
        )}
        {props.missing > 1 ? (
          <Numbers
            name="quantity"
            label={`How many ${props.name} to buy`}
            max={props.missing}
            value={count}
            onChange={setQuantity}
          />
        ) : (
          <input type="hidden" name="quantity" value={1} />
        )}
        <SubmitButton pendingText="Buying…">
          Buy {count > 1 ? `${count} ` : ""}({Cents.format(Cents.of(chosen.price * count))})
        </SubmitButton>
      </div>
      {state.message && <Alert tone={state.tone}>{state.message}</Alert>}
    </form>
  );
}

/** The fields a wish's owner can change: copies, target price, note. */
function DetailFields(props: { quantity: number; targetPrice: number | null; note: string }) {
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <span className="w-24 shrink-0">Copies wanted</span>
        <Input
          name="quantity"
          type="number"
          min={1}
          max={99}
          defaultValue={props.quantity}
          className="w-20"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <span className="w-24 shrink-0">Target price</span>
        <Input
          name="targetPrice"
          inputMode="decimal"
          placeholder="none"
          defaultValue={
            props.targetPrice === null ? "" : Cents.toPlainDollars(Cents.of(props.targetPrice))
          }
          className="w-28"
        />
        <span className="text-muted text-xs">$ per copy, optional</span>
      </label>
      <label className="flex items-center gap-2 text-sm">
        <span className="w-24 shrink-0">Note</span>
        <Input
          name="note"
          maxLength={200}
          defaultValue={props.note}
          placeholder="optional"
          className="min-w-0 flex-1"
        />
      </label>
    </>
  );
}

export function EditWishForm(props: { wish: Wish }) {
  const [state, formAction] = useActionState(updateWishAction, initialState);
  const { wish } = props;
  return (
    <details className="text-sm">
      <summary className="text-muted cursor-pointer underline">Edit</summary>
      <form action={formAction} className="mt-2 flex flex-col gap-2">
        <input type="hidden" name="wishId" value={wish.id} />
        <DetailFields quantity={wish.quantity} targetPrice={wish.targetPrice} note={wish.note} />
        <div>
          <SubmitButton pendingText="Saving…" tone="secondary">
            Save
          </SubmitButton>
        </div>
        {state.message && <Alert tone={state.tone}>{state.message}</Alert>}
      </form>
    </details>
  );
}

/**
 * "Add to wishlist" on a card's page: this card in any printing (the default) or this exact
 * printing, in a finish it comes in.
 */
export function AddWishForm(props: {
  printingId: string;
  finishes: readonly Finish[];
  printingLabel: string;
}) {
  const [state, formAction] = useActionState(addWishAction, initialState);
  const [kind, setKind] = useState<"anyPrinting" | "exactPrinting">("anyPrinting");
  const finishOptions: readonly (readonly [string, string])[] =
    kind === "anyPrinting"
      ? PREFERENCE_OPTIONS
      : props.finishes.map((finish) => [finish, FINISH_NAMES[finish]] as const);

  return (
    <form action={formAction} className="flex flex-col gap-2">
      <input type="hidden" name="printingId" value={props.printingId} />
      <fieldset className="flex flex-col gap-1 text-sm">
        <legend className="sr-only">Which printing</legend>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="kind"
            value="anyPrinting"
            checked={kind === "anyPrinting"}
            onChange={() => setKind("anyPrinting")}
          />
          Any printing (buys the cheapest one for sale)
        </label>
        <label className="flex items-center gap-2">
          <input
            type="radio"
            name="kind"
            value="exactPrinting"
            checked={kind === "exactPrinting"}
            onChange={() => setKind("exactPrinting")}
          />
          Only this printing ({props.printingLabel})
        </label>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <span className="w-24 shrink-0">Finish</span>
        {/* `key`: switching kinds starts the menu at its first choice. */}
        <Select key={kind} name="finish">
          {finishOptions.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </Select>
      </label>
      <DetailFields quantity={1} targetPrice={null} note="" />
      <div>
        <SubmitButton pendingText="Adding…" tone="secondary">
          Add to wishlist
        </SubmitButton>
      </div>
      {state.message && <Alert tone={state.tone}>{state.message}</Alert>}
    </form>
  );
}

/** Remove, as a text button (the row disappears once the server action is done). */
export function RemoveWishButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="text-muted text-sm underline disabled:opacity-60"
    >
      {pending ? "Removing…" : "Remove"}
    </button>
  );
}

/**
 * "Wish for them all" (every deck, no `deckId`) or "Wish for what it's short" (one deck), with
 * what it did next to it (task 71). `look` "link" fits in a line of links.
 */
export function WishForShortForm(props: {
  deckId?: number;
  label: string;
  look: "button" | "link";
}) {
  return (
    <WishForBulkForm
      action={wishForShortCardsAction}
      deckId={props.deckId}
      label={props.label}
      look={props.look}
    />
  );
}

/** "Wish for the maybeboard" (design doc 81, task 151): wishes for unowned maybeboard cards. */
export function WishForMaybeboardForm(props: {
  deckId: number;
  label: string;
  look: "button" | "link";
}) {
  return (
    <WishForBulkForm
      action={wishForMaybeboardAction}
      deckId={props.deckId}
      label={props.label}
      look={props.look}
    />
  );
}

function WishForBulkForm(props: {
  action: (previous: FormState, formData: FormData) => Promise<FormState>;
  deckId?: number;
  label: string;
  look: "button" | "link";
}) {
  const [state, formAction] = useActionState(props.action, initialState);
  return (
    <form action={formAction} className="inline">
      {props.deckId !== undefined && <input type="hidden" name="deckId" value={props.deckId} />}
      <WishForShortButton label={props.label} look={props.look} />
      {state.message && (
        <span
          role="status"
          className={`ml-2 text-xs ${state.tone === "error" ? "text-danger-text" : "text-success-text"}`}
        >
          {state.message}{" "}
          {state.tone === "success" && (
            <Link href="/wishlist" className="underline">
              Your wishlist
            </Link>
          )}
        </span>
      )}
    </form>
  );
}

function WishForShortButton(props: { label: string; look: "button" | "link" }) {
  const { pending } = useFormStatus();
  const className =
    props.look === "link"
      ? "underline disabled:opacity-60"
      : "rounded-md border border-line px-3 py-1.5 text-sm font-medium disabled:opacity-60";
  return (
    <button type="submit" disabled={pending} className={className}>
      {pending ? "Adding…" : props.label}
    </button>
  );
}
