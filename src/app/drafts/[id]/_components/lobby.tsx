import type { DraftView } from "@/modules/drafts";
import { Cents } from "@/shared/kernel";
import { SubmitButton } from "@/ui/form";
import {
  addBotAction,
  joinDraftAction,
  kickPlayerAction,
  leaveDraftAction,
  removeBotAction,
  startDraftAction,
} from "../../actions";
import { graceBudgetLabel, timerLabel } from "../../labels";
import { BotMark, Presence } from "./seat-marks";

/** The lobby: who has joined, and join, add a bot, start or leave. */

function lobbyHint(view: DraftView): string {
  if (view.style === "rochester") {
    return "Rochester draft: one pack is opened face-up in the center at a time. Players pick one card in snake order, and every pick is public.";
  }
  if (view.style === "winston") {
    return "Winston draft: 2 players pool 6 packs into one face-down stack and 3 piles, taking or passing piles one by one.";
  }
  if (view.style === "sealed") {
    return `Sealed: everyone opens ${view.packsPerPlayer} packs and builds from their pool. No passing.`;
  }
  return `Everyone opens ${view.packsPerPlayer} packs, one per round. Packs go left, then right, then left. Basic lands are taken out of the packs and dealt out evenly to the players instead.`;
}

export function Lobby(props: {
  view: DraftView;
  canAddBots: boolean;
  ownPackIds?: readonly number[];
}) {
  const { view } = props;
  const isSeated = view.you !== null;
  const ownPackIds = props.ownPackIds ?? [];
  const hidden = (name: string, value: number) => <input type="hidden" name={name} value={value} />;
  return (
    <section className="flex flex-col gap-4">
      <h2 className="font-medium">
        Players ({view.seats.length}/{view.maxSeats})
      </h2>
      <ul className="divide-border-subtle flex flex-col divide-y">
        {view.seats.map((seat) => (
          <li key={seat.seatNumber} className="flex items-center gap-2 py-2 text-sm">
            {seat.botNumber === null ? <Presence away={seat.away} /> : <BotMark />}
            <span className="font-medium">{seat.name}</span>
            {seat.isHost && <span className="text-muted text-xs">host</span>}
            {seat.isYou && <span className="text-muted text-xs">you</span>}
            {seat.packSource === "ownPacks" && (
              <span className="text-muted text-xs">own packs</span>
            )}
            {seat.botNumber !== null && (
              <span className="text-muted text-xs">its picks go to {view.hostName}</span>
            )}
            {seat.botNumber !== null && view.isHost && (
              <form action={removeBotAction} className="ml-auto">
                {hidden("draftId", view.id)}
                {hidden("botNumber", seat.botNumber)}
                <button type="submit" className="text-xs underline">
                  Remove (refund)
                </button>
              </form>
            )}
            {seat.botNumber === null && !seat.isHost && view.isHost && (
              <form action={kickPlayerAction} className="ml-auto">
                {hidden("draftId", view.id)}
                {hidden("seatNumber", seat.seatNumber)}
                <button type="submit" className="text-xs underline">
                  Kick (refund)
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap gap-2">
        {!isSeated && view.seats.length < view.maxSeats && (
          <form action={joinDraftAction}>
            {hidden("draftId", view.id)}
            <SubmitButton pendingText="Joining…">
              Join for {Cents.format(view.entryFee)}
            </SubmitButton>
          </form>
        )}
        {!isSeated && view.seats.length < view.maxSeats && ownPackIds.length > 0 && (
          <form action={joinDraftAction}>
            {hidden("draftId", view.id)}
            <input type="hidden" name="packItemIds" value={ownPackIds.join(",")} />
            <SubmitButton tone="secondary" pendingText="Reserving packs…">
              Join with my own packs ({ownPackIds.length})
            </SubmitButton>
          </form>
        )}
        {props.canAddBots && view.seats.length < view.maxSeats && (
          <form action={addBotAction}>
            {hidden("draftId", view.id)}
            <SubmitButton tone="secondary" pendingText="Adding…">
              {view.entryFee > 0
                ? `Add a bot (${Cents.format(view.entryFee)})`
                : "Add a bot (free)"}
            </SubmitButton>
          </form>
        )}
        {view.isHost && (
          <form action={startDraftAction}>
            {hidden("draftId", view.id)}
            <SubmitButton pendingText="Opening packs…">
              {view.style === "sealed"
                ? "Open the packs"
                : view.seats.length < 2
                  ? "Start (needs another player)"
                  : "Start the draft"}
            </SubmitButton>
          </form>
        )}
        {isSeated && (
          <form action={leaveDraftAction}>
            {hidden("draftId", view.id)}
            <SubmitButton tone="secondary" pendingText="Leaving…">
              {view.isHost ? "Close the lobby (refund everyone)" : "Leave (get your fee back)"}
            </SubmitButton>
          </form>
        )}
      </div>
      <p className="text-muted text-xs">
        {lobbyHint(view)}{" "}
        {view.secondsPerPick !== null && (
          <>
            Timer: {timerLabel(view.secondsPerPick, view.shrinkingTimer)},{" "}
            {graceBudgetLabel(view.graceBudgetSeconds)}.{" "}
          </>
        )}
        Keep this page open: when the host starts, your first pack appears here.
      </p>
    </section>
  );
}
