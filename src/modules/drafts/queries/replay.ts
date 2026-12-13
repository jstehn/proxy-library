import { sql } from "drizzle-orm";
import { z } from "zod";
import type { Actor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import { FinishSchema } from "@/shared/mtg";
import { reconstructReplay, type ReplayCardInput, type ReplayPackInput } from "../domain/replay";

// Pick-by-pick replay read model. Only ever returns data when `status = 'finished'`, so hidden
// pack information from in-progress drafts can never leak.

const CardRefSchema = z.object({ packNumber: z.number().int(), slot: z.number().int() });

export type ReplayCardView = Readonly<{
  slot: number;
  printingId: string;
  finish: string;
  picked: boolean;
}>;

export type ReplayStepView = Readonly<{
  round: number;
  pickNumber: number;
  pickInRound: number;
  packNumber: number;
  cardsInPack: readonly ReplayCardView[];
  pickedCard: ReplayCardView;
  pickedAuto: boolean;
  pickedAt: string;
}>;

type ReplaySeatView = Readonly<{
  seatNumber: number;
  name: string;
  botNumber: number | null;
  isHost: boolean;
  isYou: boolean;
  steps: readonly ReplayStepView[];
}>;

export type DraftReplayView = Readonly<{
  id: number;
  setCode: string | null;
  setName: string;
  keyruneCode: string;
  boosterType: string;
  style: string;
  hostName: string;
  finishedAt: string | null;
  seats: readonly ReplaySeatView[];
  printingIds: readonly string[];
}>;

/**
 * Full pick-by-pick replay for a finished draft, or null if the draft does not exist or has not
 * finished yet.
 */
export async function replay(
  db: DbExecutor,
  actor: Actor,
  draftId: number,
): Promise<DraftReplayView | null> {
  const draftRows = await db.execute<{
    id: number;
    set_code: string | null;
    set_name: string;
    keyrune_code: string;
    booster_type: string;
    style: string;
    host_id: string;
    host_name: string;
    finished_at: Date | null;
  }>(sql`
    select d.id, d.set_code, coalesce(s.name, d.cube->>'name') as set_name,
           coalesce(s.keyrune_code, '') as keyrune_code, d.booster_type, d.style,
           d.host_id, h.name as host_name, d.finished_at
      from drafts d
      left join card_sets s on s.code = d.set_code
      join auth_users h on h.id = d.host_id
     where d.id = ${draftId}
       and d.status = 'finished'
  `);
  const draftRow = draftRows.rows[0];
  if (draftRow === undefined) return null;

  const seatRows = await db.execute<{
    seat_number: number;
    bot_number: number;
    user_id: string;
    name: string;
  }>(sql`
    select x.seat_number, x.bot_number, x.user_id,
           case when x.bot_number = 0 then u.name else 'Bot ' || x.bot_number end as name
      from draft_seats x
      join auth_users u on u.id = x.user_id
     where x.draft_id = ${draftId}
     order by x.seat_number
  `);

  const packRows = await db.execute<{ pack_number: number; round: number }>(sql`
    select pack_number, round
      from draft_packs
     where draft_id = ${draftId}
     order by pack_number
  `);

  const cardRows = await db.execute<{
    pack_number: number;
    slot: number;
    printing_id: string;
    finish: string;
    picked_by_seat: number | null;
    pick_number: number | null;
    picked_auto: boolean;
    picked_at: Date | null;
    pick_round: number | null;
    came_from: unknown;
  }>(sql`
    select pack_number, slot, printing_id, finish, picked_by_seat, pick_number,
           picked_auto, picked_at, pick_round, came_from
      from draft_cards
     where draft_id = ${draftId}
     order by pack_number, slot
  `);

  const cardsByPack = new Map<number, ReplayCardInput[]>();
  const printingIds = new Set<string>();
  for (const row of cardRows.rows) {
    printingIds.add(row.printing_id);
    const card: ReplayCardInput = {
      slot: row.slot,
      printingId: row.printing_id,
      finish: FinishSchema.parse(row.finish),
      pick:
        row.picked_by_seat === null || row.pick_number === null || row.picked_at === null
          ? null
          : {
              seat: row.picked_by_seat,
              pickNumber: row.pick_number,
              auto: row.picked_auto,
              at: new Date(row.picked_at),
              round: row.pick_round ?? 1,
            },
      cameFrom: row.came_from === null ? null : CardRefSchema.parse(row.came_from),
    };
    const existing = cardsByPack.get(row.pack_number) ?? [];
    existing.push(card);
    cardsByPack.set(row.pack_number, existing);
  }

  const packs: ReplayPackInput[] = packRows.rows.map((pack) => ({
    packNumber: pack.pack_number,
    round: pack.round,
    cards: cardsByPack.get(pack.pack_number) ?? [],
  }));

  const reconstructed = reconstructReplay({
    status: "finished",
    seats: seatRows.rows.map((seat) => ({ seatNumber: seat.seat_number })),
    packs,
  });
  if (!reconstructed.ok) return null;

  const stepsBySeat = new Map(
    reconstructed.value.seats.map((seat) => [seat.seatNumber, seat.steps]),
  );

  const seats: ReplaySeatView[] = seatRows.rows.map((seat) => ({
    seatNumber: seat.seat_number,
    name: seat.name,
    botNumber: seat.bot_number === 0 ? null : seat.bot_number,
    isHost: seat.user_id === draftRow.host_id && seat.bot_number === 0,
    isYou: seat.user_id === actor.userId && seat.bot_number === 0,
    steps: (stepsBySeat.get(seat.seat_number) ?? []).map((step) => ({
      round: step.round,
      pickNumber: step.pickNumber,
      pickInRound: step.pickInRound,
      packNumber: step.packNumber,
      cardsInPack: step.cardsInPack.map((card) => ({
        slot: card.slot,
        printingId: card.printingId,
        finish: card.finish,
        picked: card.picked,
      })),
      pickedCard: {
        slot: step.pickedCard.slot,
        printingId: step.pickedCard.printingId,
        finish: step.pickedCard.finish,
        picked: true,
      },
      pickedAuto: step.pickedAuto,
      pickedAt: step.pickedAt.toISOString(),
    })),
  }));

  return {
    id: Number(draftRow.id),
    setCode: draftRow.set_code,
    setName: draftRow.set_name,
    keyruneCode: draftRow.keyrune_code,
    boosterType: draftRow.booster_type,
    style: draftRow.style,
    hostName: draftRow.host_name,
    finishedAt: draftRow.finished_at === null ? null : new Date(draftRow.finished_at).toISOString(),
    seats,
    printingIds: [...printingIds],
  };
}
