import { err, ok, type Result } from "@/shared/kernel";
import type { Finish } from "@/shared/mtg";
import type { CardRef } from "./abilities";
import type { Draft } from "./draft";
import type { DraftNotFinished } from "./errors";

// Pick-by-pick replay reconstruction for a finished draft. Uses only the stored packs and card
// picks: at the moment a seat made a pick, a card from that pack was still present if it was
// picked at or after that moment (breaking same-millisecond ties — such as synchronous bots — by
// pickNumber), and if it was placed into the pack by a Cogwork Librarian (`cameFrom`), only after
// that Librarian's owner finished their turn with the pack.

/** One card visible in a pack during a replay step. */
type ReplayCard = Readonly<{
  slot: number;
  printingId: string;
  finish: Finish;
  picked: boolean;
}>;

/** One pick in a seat's replay timeline. */
type ReplayStep = Readonly<{
  round: number;
  /** 1-based pick number for this seat across the whole draft. */
  pickNumber: number;
  /** 1-based pick number within this round (e.g. Pack 1 Pick 1). */
  pickInRound: number;
  packNumber: number;
  cardsInPack: readonly ReplayCard[];
  pickedCard: ReplayCard;
  pickedAuto: boolean;
  pickedAt: Date;
}>;

/** One seat's ordered pick-by-pick timeline. */
type SeatReplay = Readonly<{
  seatNumber: number;
  steps: readonly ReplayStep[];
}>;

/** Every seat's pick-by-pick replay for a finished draft. */
type DraftReplay = Readonly<{
  seats: readonly SeatReplay[];
}>;

type ReplayCardPickInput = Readonly<{
  seat: number;
  pickNumber: number;
  auto: boolean;
  at: Date;
  round: number;
}>;

export type ReplayCardInput = Readonly<{
  slot: number;
  printingId: string;
  finish: Finish;
  pick: ReplayCardPickInput | null;
  cameFrom: CardRef | null;
}>;

export type ReplayPackInput = Readonly<{
  packNumber: number;
  round: number;
  cards: readonly ReplayCardInput[];
}>;

type ReplayDraftInput = Readonly<{
  status: Draft["status"];
  seats: ReadonlyArray<Readonly<{ seatNumber: number }>>;
  packs: readonly ReplayPackInput[];
}>;

const cardRefKey = (packNumber: number, slot: number) => `${packNumber}:${slot}`;

/**
 * Compares two picks chronologically. Same-timestamp ties (for example bots picking synchronously
 * in a single transaction) are broken by `pickNumber`, which increases as a pack passes around the
 * table or as a seat takes multiple cards in one turn.
 */
function comparePickOrder(first: ReplayCardPickInput, second: ReplayCardPickInput): number {
  const timeDifference = first.at.getTime() - second.at.getTime();
  if (timeDifference !== 0) return timeDifference;
  return first.pickNumber - second.pickNumber;
}

/**
 * For a Cogwork Librarian placed into `pack`, finds the pick that ended its previous owner's turn
 * with `pack`. The Librarian was only in `pack` for picks strictly after that moment.
 */
function librarianEntryPick(
  pack: ReplayPackInput,
  candidate: ReplayCardInput,
  cardsByRef: ReadonlyMap<string, ReplayCardInput>,
): ReplayCardPickInput | null {
  if (candidate.cameFrom === null) return null;
  const origin = cardsByRef.get(cardRefKey(candidate.cameFrom.packNumber, candidate.cameFrom.slot));
  if (origin === undefined || origin.pick === null) return null;
  const returningSeat = origin.pick.seat;
  const returningSeatPicks = pack.cards
    .filter(
      (card) =>
        card.slot !== candidate.slot &&
        card.pick !== null &&
        card.pick.seat === returningSeat &&
        (candidate.pick === null || comparePickOrder(card.pick, candidate.pick) < 0),
    )
    .map((card) => card.pick)
    .filter((pick): pick is ReplayCardPickInput => pick !== null)
    .sort((first, second) => first.pickNumber - second.pickNumber);
  if (returningSeatPicks.length === 0) return null;

  // Group into consecutive-pickNumber visits to `pack`; a Librarian turn takes 2+ cards in a row.
  const visits: ReplayCardPickInput[][] = [];
  for (const pick of returningSeatPicks) {
    const current = visits[visits.length - 1];
    if (current !== undefined && pick.pickNumber === current[current.length - 1].pickNumber + 1) {
      current.push(pick);
    } else {
      visits.push([pick]);
    }
  }
  const librarianVisit = visits.find((visit) => visit.length >= 2) ?? visits[0];
  return librarianVisit[librarianVisit.length - 1] ?? null;
}

/** Whether `candidate` was sitting in `pack` when `thisCard` was picked. */
function wasInPackAtPick(
  pack: ReplayPackInput,
  candidate: ReplayCardInput,
  thisCard: ReplayCardInput,
  thisPick: ReplayCardPickInput,
  cardsByRef: ReadonlyMap<string, ReplayCardInput>,
): boolean {
  if (candidate.slot === thisCard.slot) return true;
  const enteredAfter = librarianEntryPick(pack, candidate, cardsByRef);
  if (enteredAfter !== null && comparePickOrder(thisPick, enteredAfter) <= 0) {
    return false;
  }
  if (candidate.pick === null) return true;
  return comparePickOrder(candidate.pick, thisPick) >= 0;
}

/**
 * Reconstructs every seat's pick-by-pick timeline for a finished draft. Refuses unfinished drafts
 * so hidden pack information can never be reconstructed mid-draft.
 */
export function reconstructReplay(draft: ReplayDraftInput): Result<DraftReplay, DraftNotFinished> {
  if (draft.status !== "finished") return err({ kind: "DraftNotFinished" });

  const cardsByRef = new Map<string, ReplayCardInput>();
  for (const pack of draft.packs) {
    for (const card of pack.cards) {
      cardsByRef.set(cardRefKey(pack.packNumber, card.slot), card);
    }
  }

  const orderedSeats = [...draft.seats].sort(
    (first, second) => first.seatNumber - second.seatNumber,
  );
  const seats: SeatReplay[] = orderedSeats.map(({ seatNumber }) => {
    const pickedEntries: Array<{
      pack: ReplayPackInput;
      card: ReplayCardInput;
      pick: ReplayCardPickInput;
    }> = [];
    for (const pack of draft.packs) {
      for (const card of pack.cards) {
        if (card.pick !== null && card.pick.seat === seatNumber) {
          pickedEntries.push({ pack, card, pick: card.pick });
        }
      }
    }
    pickedEntries.sort(
      (first, second) =>
        first.pick.pickNumber - second.pick.pickNumber ||
        comparePickOrder(first.pick, second.pick) ||
        first.pack.packNumber - second.pack.packNumber ||
        first.card.slot - second.card.slot,
    );

    const picksPerRound = new Map<number, number>();
    const steps: ReplayStep[] = pickedEntries.map(({ pack, card, pick }) => {
      const pickInRound = (picksPerRound.get(pick.round) ?? 0) + 1;
      picksPerRound.set(pick.round, pickInRound);

      const cardsInPack: ReplayCard[] = [...pack.cards]
        .filter((candidate) => wasInPackAtPick(pack, candidate, card, pick, cardsByRef))
        .sort((first, second) => first.slot - second.slot)
        .map((candidate) => ({
          slot: candidate.slot,
          printingId: candidate.printingId,
          finish: candidate.finish,
          picked: candidate.slot === card.slot,
        }));

      const pickedCard: ReplayCard = {
        slot: card.slot,
        printingId: card.printingId,
        finish: card.finish,
        picked: true,
      };

      return {
        round: pick.round,
        pickNumber: pick.pickNumber,
        pickInRound,
        packNumber: pack.packNumber,
        cardsInPack,
        pickedCard,
        pickedAuto: pick.auto,
        pickedAt: pick.at,
      };
    });

    return { seatNumber, steps };
  });

  return ok({ seats });
}
