"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import {
  BULK_SELL_PRESETS,
  type BulkSellPresetId,
  type BulkSellPreview,
} from "@/modules/store/client";
import { Cents } from "@/shared/kernel";
import { type Rarity } from "@/shared/mtg";
import { Button } from "@/ui/button";
import { Dialog } from "@/ui/dialog";
import { Alert } from "@/ui/form";
import { previewBulkSellAction, sellCartAction, type SellCartItem } from "../actions";
import { setSellCart } from "../sell-cart-store";

type SetOption = Readonly<{ code: string; name: string }>;

type BulkSellDialogProps = {
  open: boolean;
  onClose: () => void;
  sets: readonly SetOption[];
  buylistRateBps: number;
  onNotice: (notice: { tone: "success" | "error"; text: string }) => void;
};

const MAX_PRICE_OPTIONS: readonly { label: string; cents: number | null }[] = [
  { label: "Any market price", cents: null },
  { label: "Up to $0.25", cents: 25 },
  { label: "Up to $0.50", cents: 50 },
  { label: "Up to $1.00", cents: 100 },
  { label: "Up to $2.00", cents: 200 },
  { label: "Up to $5.00", cents: 500 },
];

const RARITY_LABELS: Record<Rarity, string> = {
  common: "Common",
  uncommon: "Uncommon",
  rare: "Rare",
  mythic: "Mythic",
  special: "Special",
  bonus: "Bonus",
};

const FILTERABLE_RARITIES: readonly Rarity[] = ["common", "uncommon", "rare", "mythic"];

const CONTROLS_GRID_CLASS =
  "border-border-subtle bg-surface/50 grid gap-3 rounded-lg border p-3 sm:grid-cols-2 lg:grid-cols-4";

const PREVIEW_HEADER_CLASS =
  "border-border-subtle bg-surface/40 flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2 text-xs";

export function BulkSellDialog(props: BulkSellDialogProps) {
  const { open, onClose, sets, buylistRateBps, onNotice } = props;
  const defaultPreset = BULK_SELL_PRESETS[0];

  const [presetId, setPresetId] = useState<BulkSellPresetId | "custom">(defaultPreset.id);
  const [keep, setKeep] = useState<number>(defaultPreset.criteria.keep);
  const [rarities, setRarities] = useState<readonly Rarity[]>(defaultPreset.criteria.rarities);
  const [maxMarketCents, setMaxMarketCents] = useState<number | null>(
    defaultPreset.criteria.maxMarketCents,
  );
  const [setCode, setSetCode] = useState<string | null>(defaultPreset.criteria.setCode);
  const [protectInDecks, setProtectInDecks] = useState<boolean>(
    defaultPreset.criteria.protectInDecks,
  );
  const [keepFoils, setKeepFoils] = useState<boolean>(defaultPreset.criteria.keepFoils);

  const [preview, setPreview] = useState<BulkSellPreview | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [errorState, setErrorState] = useState<{ message: string; pricesChanged: boolean } | null>(
    null,
  );
  const [isPreviewing, startPreviewing] = useTransition();
  const [isSelling, startSelling] = useTransition();

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void previewBulkSellAction({
      keep,
      rarities: [...rarities],
      maxMarketCents,
      setCode,
      protectInDecks,
      keepFoils,
    }).then((result) => {
      if (cancelled) return;
      setPreview(result.preview);
      setIsLoadingPreview(false);
      setErrorState(null);
    });
    return () => {
      cancelled = true;
    };
  }, [open, keep, rarities, maxMarketCents, setCode, protectInDecks, keepFoils]);

  function refreshPreview() {
    setErrorState(null);
    startPreviewing(async () => {
      const result = await previewBulkSellAction({
        keep,
        rarities: [...rarities],
        maxMarketCents,
        setCode,
        protectInDecks,
        keepFoils,
      });
      setPreview(result.preview);
    });
  }

  function applyPreset(id: BulkSellPresetId) {
    const found = BULK_SELL_PRESETS.find((preset) => preset.id === id);
    if (!found) return;
    setIsLoadingPreview(true);
    setPresetId(found.id);
    setKeep(found.criteria.keep);
    setRarities(found.criteria.rarities);
    setMaxMarketCents(found.criteria.maxMarketCents);
    setSetCode(found.criteria.setCode);
    setProtectInDecks(found.criteria.protectInDecks);
    setKeepFoils(found.criteria.keepFoils);
  }

  function toggleRarity(rarity: Rarity) {
    setIsLoadingPreview(true);
    setPresetId("custom");
    setRarities((previous) =>
      previous.includes(rarity)
        ? previous.filter((item) => item !== rarity)
        : [...previous, rarity],
    );
  }

  function stageInCart() {
    if (!preview || preview.items.length === 0) return;
    setSellCart((previous) => {
      const merged = new Map(
        previous.map((item) => [`${item.printingId}/${item.finish}`, item] as const),
      );
      for (const item of preview.items) {
        merged.set(`${item.printingId}/${item.finish}`, item as SellCartItem);
      }
      return [...merged.values()].sort(
        (a, b) => b.unitPayoutCents * b.quantity - a.unitPayoutCents * a.quantity,
      );
    });
    onNotice({
      tone: "success",
      text: `Staged ${preview.totalCopies} ${preview.totalCopies === 1 ? "card" : "cards"} (${Cents.format(Cents.of(preview.totalPayoutCents))}) into your sell cart.`,
    });
    onClose();
  }

  function sellNow() {
    if (!preview || preview.items.length === 0) return;
    setErrorState(null);
    startSelling(async () => {
      const result = await sellCartAction({
        lines: preview.items.map((item) => ({
          printingId: item.printingId,
          finish: item.finish,
          quantity: item.quantity,
        })),
        expectedTotal: preview.totalPayoutCents,
      });
      if (result.ok) {
        onNotice({ tone: "success", text: result.message });
        onClose();
      } else {
        setErrorState({ message: result.message, pricesChanged: result.pricesChanged });
      }
    });
  }

  const buylistPct = Math.round(buylistRateBps / 100);
  const busyPreview = isPreviewing || isLoadingPreview;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Bulk sell with payout preview"
      size="xl"
      showCloseButton
    >
      <div className="flex flex-col gap-4 p-4">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Bulk sell presets">
          {BULK_SELL_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyPreset(preset.id)}
              aria-pressed={presetId === preset.id}
              title={preset.description}
              className={`border-line rounded-md border px-3 py-1.5 text-xs font-medium ${
                presetId === preset.id
                  ? "bg-accent text-accent-foreground"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <div className={CONTROLS_GRID_CLASS}>
          <div className="flex flex-col gap-1">
            <span className="text-muted text-xs font-medium">Keep copies</span>
            <div className="border-line inline-flex overflow-hidden rounded-md border text-xs">
              {([0, 1, 4] as const).map((option, index) => (
                <button
                  key={option}
                  type="button"
                  onClick={() => {
                    setIsLoadingPreview(true);
                    setPresetId("custom");
                    setKeep(option);
                  }}
                  aria-pressed={keep === option}
                  className={`flex-1 px-2.5 py-1 font-medium ${
                    index > 0 ? "border-line border-l" : ""
                  } ${keep === option ? "bg-accent text-accent-foreground" : "text-muted"}`}
                >
                  {option === 0 ? "None" : option}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted font-medium">Max market price</span>
            <select
              value={maxMarketCents === null ? "" : String(maxMarketCents)}
              onChange={(event) => {
                setIsLoadingPreview(true);
                setPresetId("custom");
                setMaxMarketCents(event.target.value === "" ? null : Number(event.target.value));
              }}
              className="border-line bg-background rounded-md border px-2 py-1 text-xs"
            >
              {MAX_PRICE_OPTIONS.map((option) => (
                <option
                  key={option.label}
                  value={option.cents === null ? "" : String(option.cents)}
                >
                  {option.label}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted font-medium">Set</span>
            <select
              value={setCode ?? ""}
              onChange={(event) => {
                setIsLoadingPreview(true);
                setPresetId("custom");
                setSetCode(event.target.value === "" ? null : event.target.value);
              }}
              className="border-line bg-background rounded-md border px-2 py-1 text-xs"
            >
              <option value="">All sets</option>
              {sets.map((set) => (
                <option key={set.code} value={set.code}>
                  {set.name} ({set.code.toUpperCase()})
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col justify-center gap-1.5 text-xs">
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={protectInDecks}
                onChange={(event) => {
                  setIsLoadingPreview(true);
                  setPresetId("custom");
                  setProtectInDecks(event.target.checked);
                }}
              />
              Protect copies in decks
            </label>
            <label className="flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={keepFoils}
                onChange={(event) => {
                  setIsLoadingPreview(true);
                  setPresetId("custom");
                  setKeepFoils(event.target.checked);
                }}
              />
              Keep foils &amp; etched
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted font-medium">Rarities:</span>
          {FILTERABLE_RARITIES.map((rarity) => (
            <label key={rarity} className="flex cursor-pointer items-center gap-1">
              <input
                type="checkbox"
                checked={rarities.includes(rarity)}
                onChange={() => toggleRarity(rarity)}
              />
              {RARITY_LABELS[rarity]}
            </label>
          ))}
          <span className="text-muted ml-auto">Buylist pays {buylistPct}% of market</span>
        </div>

        {errorState && (
          <Alert tone="error">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>{errorState.message}</span>
              {errorState.pricesChanged && (
                <Button type="button" variant="secondary" onClick={refreshPreview}>
                  Refresh preview
                </Button>
              )}
            </div>
          </Alert>
        )}

        <div className="border-border-subtle rounded-lg border">
          <div className={PREVIEW_HEADER_CLASS}>
            {busyPreview || !preview ? (
              <span className="text-muted">Calculating payout preview…</span>
            ) : (
              <>
                <span className="font-semibold tabular-nums">
                  {preview.totalCopies} {preview.totalCopies === 1 ? "copy" : "copies"} (
                  {preview.items.length} unique) ·{" "}
                  {Cents.format(Cents.of(preview.totalPayoutCents))}
                </span>
                <div className="text-muted flex flex-wrap gap-2 tabular-nums">
                  {preview.byRarity.map((entry) => (
                    <span key={entry.rarity}>
                      {entry.copies} {RARITY_LABELS[entry.rarity].toLowerCase()} (
                      {Cents.format(Cents.of(entry.payoutCents))})
                    </span>
                  ))}
                </div>
              </>
            )}
          </div>

          {preview && !busyPreview && (
            <>
              {(preview.truncatedCount > 0 ||
                preview.protectedByDecks > 0 ||
                preview.skippedOverCap > 0 ||
                preview.skippedUnpriced > 0) && (
                <p className="text-muted border-border-subtle border-b px-3 py-1.5 text-xs">
                  {preview.truncatedCount > 0 &&
                    `Showing the first ${preview.items.length} lines (${preview.truncatedCount} more match — sell this batch, then run bulk sell again). `}
                  {preview.protectedByDecks > 0 &&
                    `${preview.protectedByDecks} in decks protected. `}
                  {preview.skippedOverCap > 0 &&
                    `${preview.skippedOverCap} above price cap skipped. `}
                  {preview.skippedUnpriced > 0 &&
                    `${preview.skippedUnpriced} with $0.00 buylist value skipped.`}
                </p>
              )}

              {preview.items.length === 0 ? (
                <p className="text-muted p-4 text-center text-sm">
                  No cards match these bulk-sell filters.
                </p>
              ) : (
                <ul className="divide-border-subtle max-h-64 divide-y overflow-y-auto px-3 text-xs">
                  {preview.items.map((item) => (
                    <li
                      key={`${item.printingId}/${item.finish}`}
                      className="flex items-center justify-between gap-3 py-1.5"
                    >
                      <div className="min-w-0 flex-1">
                        <Link
                          href={`/cards/${item.printingId}`}
                          className="font-medium hover:underline"
                        >
                          {item.name}
                        </Link>
                        <span className="text-muted ml-1.5">
                          {item.setCode.toUpperCase()} #{item.collectorNumber}
                          {item.finish !== "nonfoil" ? ` · ${item.finish}` : ""} · {item.rarity}
                        </span>
                        {item.deckNote && (
                          <span className="ml-2 text-sky-700 dark:text-sky-400">
                            {item.deckNote}
                          </span>
                        )}
                      </div>
                      <span className="text-muted tabular-nums">
                        {item.quantity}/{item.owned} ×{" "}
                        {Cents.format(Cents.of(item.unitPayoutCents))}
                      </span>
                      <span className="w-16 text-right font-medium tabular-nums">
                        {Cents.format(Cents.of(item.unitPayoutCents * item.quantity))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={busyPreview || isSelling || !preview || preview.items.length === 0}
            onClick={stageInCart}
          >
            Stage in sell cart
          </Button>
          <Button
            type="button"
            disabled={busyPreview || isSelling || !preview || preview.items.length === 0}
            onClick={sellNow}
          >
            {isSelling
              ? "Selling…"
              : `Sell now (${Cents.format(Cents.of(preview?.totalPayoutCents ?? 0))})`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
