import { and, asc, eq, inArray } from "drizzle-orm";
import type { Actor } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import type { Finish } from "@/shared/mtg";
import { realSerializedCopies } from "../infrastructure/schema";

// Read models for individual serialized copies (ADR 0011 option b, Task #68).

/** One serialized copy owned for real, for display on card and collection pages. */
export type SerializedCopyRow = Readonly<{
  id: number;
  printingId: string;
  finish: Finish;
  serialNumber: number;
  maxSerial: number;
  location: string | null;
  addedAt: string;
}>;

function toSerializedCopyRow(row: typeof realSerializedCopies.$inferSelect): SerializedCopyRow {
  return {
    id: row.id,
    printingId: row.printingId,
    finish: row.finish as Finish,
    serialNumber: row.serialNumber,
    maxSerial: row.maxSerial,
    location: row.location,
    addedAt: row.addedAt.toISOString(),
  };
}

/** All serialized copies of one printing the actor owns for real, ordered by finish and number. */
export async function serializedOf(
  db: DbExecutor,
  actor: Actor,
  printingId: string,
): Promise<SerializedCopyRow[]> {
  const rows = await db
    .select()
    .from(realSerializedCopies)
    .where(
      and(
        eq(realSerializedCopies.userId, actor.userId),
        eq(realSerializedCopies.printingId, printingId),
      ),
    )
    .orderBy(
      asc(realSerializedCopies.finish),
      asc(realSerializedCopies.serialNumber),
      asc(realSerializedCopies.id),
    );
  return rows.map(toSerializedCopyRow);
}

/** All serialized copies owned by the actor across a batch of printings, keyed by printing id. */
export async function serializedByPrinting(
  db: DbExecutor,
  actor: Actor,
  printingIds: readonly string[],
): Promise<Map<string, SerializedCopyRow[]>> {
  if (printingIds.length === 0) return new Map();
  const rows = await db
    .select()
    .from(realSerializedCopies)
    .where(
      and(
        eq(realSerializedCopies.userId, actor.userId),
        inArray(realSerializedCopies.printingId, [...new Set(printingIds)]),
      ),
    )
    .orderBy(
      asc(realSerializedCopies.printingId),
      asc(realSerializedCopies.finish),
      asc(realSerializedCopies.serialNumber),
      asc(realSerializedCopies.id),
    );
  const byPrinting = new Map<string, SerializedCopyRow[]>();
  for (const row of rows) {
    const item = toSerializedCopyRow(row);
    byPrinting.set(row.printingId, [...(byPrinting.get(row.printingId) ?? []), item]);
  }
  return byPrinting;
}
