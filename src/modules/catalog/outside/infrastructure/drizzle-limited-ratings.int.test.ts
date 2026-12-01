// Saving 17Lands ratings and matching their card names to the catalog (design doc 77).
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { close, db, loadFixtureCatalog } from "../../../../../tests/integration/harness";
import { drizzleLimitedRatingsRepository } from "./drizzle-limited-ratings";

afterAll(async () => {
  await db.execute(sql`delete from limited_ratings where set_code = 'BLB'`);
  await close();
});

let card: { name: string; oracle_id: string };
let doubleFaced: { name: string; oracle_id: string } | undefined;

beforeAll(async () => {
  await loadFixtureCatalog();
  const plain = await db.execute<{ name: string; oracle_id: string }>(sql`
    select name, oracle_id from printings where set_code = 'BLB' and name not like '% // %'
     order by name limit 1
  `);
  card = plain.rows[0];
  const faces = await db.execute<{ name: string; oracle_id: string }>(sql`
    select name, oracle_id from printings where name like '% // %' order by name limit 1
  `);
  doubleFaced = faces.rows[0];
});

describe("drizzleLimitedRatingsRepository", () => {
  it("matches names, and a double-faced card by its front face", async () => {
    const repository = drizzleLimitedRatingsRepository(db);
    const front = doubleFaced?.name.split(" // ")[0];
    const names = [card.name, "Not A Real Card", ...(front === undefined ? [] : [front])];
    const matched = await repository.resolveOracleIds("BLB", names);
    expect(matched.get(card.name)).toBe(card.oracle_id);
    expect(matched.has("Not A Real Card")).toBe(false);
    if (front !== undefined) expect(matched.get(front)).toBe(doubleFaced?.oracle_id);
  });

  it("replaces a set's ratings", async () => {
    const repository = drizzleLimitedRatingsRepository(db);
    const at = new Date("2026-12-01T00:00:00Z");
    const row = { oracleId: card.oracle_id, gamesInHand: 900, winRateInHand: 0.56 };
    await repository.replaceSetRatings("BLB", [row], at);
    await repository.replaceSetRatings("BLB", [{ ...row, gamesInHand: 1200 }], at);
    const saved = await db.execute<{ games_in_hand: number }>(
      sql`select games_in_hand from limited_ratings where set_code = 'BLB'`,
    );
    expect(saved.rows).toEqual([{ games_in_hand: 1200 }]);
  });
});
