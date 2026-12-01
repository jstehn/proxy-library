import { eq, sql } from "drizzle-orm";
import type { DbExecutor } from "@/shared/db";
import type { LimitedRatingsRepository } from "../application/ports";
import { limitedRatings } from "./schema";

const INSERT_BATCH_SIZE = 500;

export function drizzleLimitedRatingsRepository(db: DbExecutor): LimitedRatingsRepository {
  return {
    async resolveOracleIds(setCode, names) {
      const wanted = [...new Set(names)];
      if (wanted.length === 0) return new Map();
      // 17Lands writes a double-faced card by its front face. A printing of the set itself wins
      // over one elsewhere (a bonus sheet card lives under its own set code).
      const rows = await db.execute<{ key: string; oracle_id: string }>(sql`
        with matches as (
          select p.name as key, p.oracle_id, p.set_code = ${setCode} as in_set
            from printings p
           where p.name = any(${sql.param(wanted)}::text[])
          union all
          select split_part(p.name, ' // ', 1) as key, p.oracle_id, p.set_code = ${setCode} as in_set
            from printings p
           where p.name like '% // %'
             and split_part(p.name, ' // ', 1) = any(${sql.param(wanted)}::text[])
        )
        select distinct on (key) key, oracle_id
          from matches
         order by key, in_set desc, oracle_id
      `);
      return new Map(rows.rows.map((row) => [row.key, row.oracle_id]));
    },

    async replaceSetRatings(setCode, rows, syncedAt) {
      await db.delete(limitedRatings).where(eq(limitedRatings.setCode, setCode));
      for (let start = 0; start < rows.length; start += INSERT_BATCH_SIZE) {
        await db
          .insert(limitedRatings)
          .values(
            rows
              .slice(start, start + INSERT_BATCH_SIZE)
              .map((row) => ({ setCode, ...row, syncedAt })),
          )
          // Two 17Lands names can land on one card (a reprint's two names): keep the first.
          .onConflictDoNothing();
      }
    },
  };
}
