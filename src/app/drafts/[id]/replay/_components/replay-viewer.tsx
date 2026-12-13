"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PrintingCard } from "@/modules/catalog";
import type { DraftReplayView, ReplayCardView, ReplayStepView } from "@/modules/drafts";
import { curveSlotLabel } from "@/shared/mtg";
import { Button } from "@/ui/button";
import { Select } from "@/ui/field";
import { CardImage } from "@/ui/mtg/card-image";
import { COLUMN_LABELS, curveOf, poolColumns, stacksOf } from "../../_components/pool";

const CARD_FACE = "bg-surface-raised aspect-[146/204] w-full rounded-[4.5%]";
const FOIL_SHEEN = "bg-gradient-to-br from-fuchsia-400/35 via-transparent to-cyan-300/40";

type ReplayViewerProps = Readonly<{
  replay: DraftReplayView;
  printings: Readonly<Record<string, PrintingCard>>;
}>;

/** Interactive pick-by-pick replay stepper with seat switcher, pack grid, and running pool. */
export function ReplayViewer(props: ReplayViewerProps) {
  const { replay, printings } = props;
  const defaultSeat =
    replay.seats.find((seat) => seat.isYou)?.seatNumber ?? replay.seats[0]?.seatNumber ?? 0;
  const [selectedSeatNumber, setSelectedSeatNumber] = useState<number>(defaultSeat);
  const [stepIndex, setStepIndex] = useState<number>(0);

  const currentSeat =
    replay.seats.find((seat) => seat.seatNumber === selectedSeatNumber) ?? replay.seats[0];
  const steps = currentSeat?.steps ?? [];
  const clampedIndex = Math.min(Math.max(0, stepIndex), Math.max(0, steps.length - 1));
  const currentStep = steps[clampedIndex] ?? null;

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      const target = event.target;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLSelectElement ||
        target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (event.key === "ArrowLeft") {
        setStepIndex((previous) => Math.max(0, previous - 1));
      } else if (event.key === "ArrowRight") {
        setStepIndex((previous) => Math.min(Math.max(0, steps.length - 1), previous + 1));
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [steps.length]);

  if (currentSeat === undefined || currentStep === null) {
    return <p className="text-muted text-sm">No picks were recorded for this draft.</p>;
  }

  const rounds = [...new Set(steps.map((step) => step.round))];
  const draftedSoFar = steps.slice(0, clampedIndex + 1);
  const pickedPrinting = printings[currentStep.pickedCard.printingId];

  function handleSeatChange(nextSeatNumber: number) {
    setSelectedSeatNumber(nextSeatNumber);
    setStepIndex(0);
  }

  function jumpToRound(round: number) {
    const firstIndex = steps.findIndex((step) => step.round === round);
    if (firstIndex >= 0) setStepIndex(firstIndex);
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="border-border-subtle flex flex-wrap items-center gap-3 rounded-lg border p-3">
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted">Seat</span>
          <Select
            controlSize="sm"
            aria-label="Select seat"
            value={currentSeat.seatNumber}
            onChange={(event) => handleSeatChange(Number(event.target.value))}
          >
            {replay.seats.map((seat) => (
              <option key={seat.seatNumber} value={seat.seatNumber}>
                Seat {seat.seatNumber + 1}: {seat.name}
                {seat.isYou ? " (you)" : ""}
              </option>
            ))}
          </Select>
        </label>

        {rounds.length > 1 && (
          <div className="flex items-center gap-1">
            {rounds.map((round) => (
              <Button
                key={round}
                type="button"
                size="sm"
                variant={currentStep.round === round ? "primary" : "secondary"}
                onClick={() => jumpToRound(round)}
              >
                Pack {round}
              </Button>
            ))}
          </div>
        )}

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={clampedIndex === 0}
            onClick={() => setStepIndex((previous) => Math.max(0, previous - 1))}
          >
            Previous
          </Button>
          <Select
            controlSize="sm"
            aria-label="Jump to pick"
            value={clampedIndex}
            onChange={(event) => setStepIndex(Number(event.target.value))}
          >
            {steps.map((step, index) => {
              const cardName = printings[step.pickedCard.printingId]?.name ?? "Unknown card";
              return (
                <option key={step.pickNumber} value={index}>
                  P{step.round}P{step.pickInRound} — {cardName}
                  {step.pickedAuto ? " (auto)" : ""}
                </option>
              );
            })}
          </Select>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={clampedIndex >= steps.length - 1}
            onClick={() => setStepIndex((previous) => Math.min(steps.length - 1, previous + 1))}
          >
            Next
          </Button>
        </div>
      </section>

      <section className="flex flex-col gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-medium">
            Pack {currentStep.round}, Pick {currentStep.pickInRound}{" "}
            <span className="text-muted text-sm font-normal">
              (overall pick {currentStep.pickNumber} of {steps.length} ·{" "}
              {currentStep.cardsInPack.length} cards in pack)
            </span>
          </h2>
          <p className="text-sm">
            Picked <span className="font-semibold">{pickedPrinting?.name ?? "Unknown card"}</span>
            {currentStep.pickedCard.finish !== "nonfoil" && (
              <span className="text-xs text-sky-600 dark:text-sky-400">
                {" "}
                ({currentStep.pickedCard.finish})
              </span>
            )}
            {currentStep.pickedAuto && <span className="text-muted text-xs"> · auto-picked</span>}
          </p>
        </div>

        <ul
          className="grid grid-cols-3 gap-2 sm:grid-cols-5 lg:grid-cols-7"
          aria-label="Cards in pack"
        >
          {currentStep.cardsInPack.map((card) => (
            <PackCardTile
              key={`${currentStep.packNumber}:${card.slot}`}
              card={card}
              printing={printings[card.printingId]}
              pickedAuto={card.picked && currentStep.pickedAuto}
            />
          ))}
        </ul>
      </section>

      <RunningPool steps={draftedSoFar} seatName={currentSeat.name} printings={printings} />
    </div>
  );
}

function PackCardTile(props: {
  card: ReplayCardView;
  printing: PrintingCard | undefined;
  pickedAuto: boolean;
}) {
  const { card, printing, pickedAuto } = props;
  const label = printing?.name ?? "Unknown card";
  return (
    <li className="flex flex-col gap-1">
      <Link
        href={`/cards/${card.printingId}`}
        className={`relative block w-full rounded-[4.5%] ${
          card.picked
            ? "ring-offset-background ring-4 ring-emerald-500 ring-offset-2"
            : "opacity-85 hover:opacity-100"
        }`}
      >
        {printing?.hasImage ? (
          <CardImage
            src={`/api/images/${printing.id}/normal/front`}
            alt={label}
            width={146}
            height={204}
            className={CARD_FACE}
          />
        ) : (
          <span className={`${CARD_FACE} flex items-center justify-center p-2 text-center text-xs`}>
            {label}
          </span>
        )}
        {card.finish !== "nonfoil" && (
          <span
            aria-hidden
            className={`${FOIL_SHEEN} pointer-events-none absolute inset-0 rounded-[4.5%]`}
          />
        )}
        {card.picked && (
          <span className="absolute top-1.5 left-1.5 rounded bg-emerald-600 px-1.5 py-0.5 text-xs font-semibold text-white">
            {pickedAuto ? "Auto-picked" : "Picked"}
          </span>
        )}
      </Link>
      <span className="truncate text-xs">
        {label}
        {card.finish !== "nonfoil" && (
          <span className="text-sky-600 dark:text-sky-400"> ({card.finish})</span>
        )}
      </span>
    </li>
  );
}

function RunningPool(props: {
  steps: readonly ReplayStepView[];
  seatName: string;
  printings: Readonly<Record<string, PrintingCard>>;
}) {
  const faceOf = (step: ReplayStepView) => props.printings[step.pickedCard.printingId]?.faces[0];
  const columns = poolColumns(props.steps, faceOf);
  const curve = curveOf(props.steps, faceOf);
  const maxCount = Math.max(1, ...curve);

  return (
    <section className="border-border-subtle flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
        <h2 className="font-medium">
          {props.seatName}&apos;s pool so far ({props.steps.length})
        </h2>
        <figure className="flex items-end gap-1" aria-label="Mana curve of drafted spells">
          {curve.map((count, index) => (
            <span
              key={index}
              className="text-muted flex w-6 flex-col items-center gap-0.5 text-[10px]"
            >
              <span className="tabular-nums">{count}</span>
              <span
                aria-hidden
                className="bg-muted w-4 rounded-sm"
                style={{ height: `${Math.max(2, (count / maxCount) * 28)}px` }}
              />
              <span>{curveSlotLabel(index)}</span>
            </span>
          ))}
        </figure>
      </div>
      <div className="flex flex-wrap gap-4">
        {columns.map(({ column, cards }) => (
          <div key={column} className="flex w-40 flex-col gap-1">
            <h3 className="text-muted text-xs font-semibold">
              {COLUMN_LABELS[column]} ({cards.length})
            </h3>
            <ul className="flex flex-col gap-0.5 text-sm">
              {stacksOf(
                cards,
                (step) => `${step.pickedCard.printingId}/${step.pickedCard.finish}`,
              ).map(({ card, count, all }) => {
                const isLatest = all.some(
                  (each) => each.pickNumber === props.steps[props.steps.length - 1]?.pickNumber,
                );
                return (
                  <li
                    key={`${card.packNumber}:${card.pickedCard.slot}`}
                    className={`truncate ${isLatest ? "font-semibold text-emerald-700 dark:text-emerald-400" : ""}`}
                    title={`P${card.round}P${card.pickInRound}`}
                  >
                    {count > 1 && <span className="tabular-nums">{count} × </span>}
                    {props.printings[card.pickedCard.printingId]?.name ?? "Unknown card"}
                    {card.pickedCard.finish !== "nonfoil" && (
                      <span className="text-xs text-sky-600 dark:text-sky-400">
                        {" "}
                        {card.pickedCard.finish}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}
