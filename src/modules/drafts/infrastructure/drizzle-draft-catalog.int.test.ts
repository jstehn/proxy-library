// The draft catalog's card facts read 17Lands ratings (design doc 77) from real Postgres.
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrintingId, SetCode } from "@/modules/catalog";
import { close, db, loadFixtureCatalog } from "../../../../tests/integration/harness";
import { drizzleDraftCatalog } from "./drizzle-draft-catalog";

afterAll(async () => {
  await db.execute(sql`delete from limited_ratings where set_code in ('BLB', 'OLD')`);
  await close();
});

type Printing = { id: string; oracle_id: string };
let printings: Printing[] = [];

beforeAll(async () => {
  await loadFixtureCatalog();
  const rows = await db.execute<Printing>(sql`
    select distinct on (oracle_id) id, oracle_id from printings
     where set_code = 'BLB' and type_line not like 'Basic Land%'
     order by oracle_id, id limit 4
  `);
  printings = rows.rows;
  const [strong, average, weak, rare] = printings;
  const at = new Date("2026-12-01T00:00:00Z");
  await db.execute(sql`delete from limited_ratings where set_code in ('BLB', 'OLD')`);
  await db.execute(sql`
    insert into limited_ratings (set_code, oracle_id, games_in_hand, win_rate_in_hand, synced_at)
    values ('BLB', ${strong.oracle_id}, 5000, 0.60, ${at}),
           ('BLB', ${average.oracle_id}, 5000, 0.55, ${at}),
           ('BLB', ${weak.oracle_id}, 5000, 0.50, ${at}),
           ('BLB', ${rare.oracle_id}, 100, 0.70, ${at}),
           ('OLD', ${weak.oracle_id}, 9000, 0.58, ${at})
  `);
});

const ids = () => printings.map((printing) => PrintingId.of(printing.id));

describe("cardFacts with 17Lands ratings", () => {
  it("scores each card against the draft's set, and leaves cards with few games unrated", async () => {
    const facts = await drizzleDraftCatalog(db).cardFacts(ids(), SetCode.of("BLB"));
    const [strong, average, weak, rare] = ids().map((id) => facts.get(id)?.limitedScore);
    expect(strong).toBeGreaterThan(1);
    expect(average).toBeCloseTo(0, 5);
    expect(weak).toBeLessThan(-1);
    expect(rare).toBeNull();
  });

  it("with no set (a cube), uses the set each card was most played in", async () => {
    const facts = await drizzleDraftCatalog(db).cardFacts(ids(), null);
    // The weak BLB card has more games in OLD, where it is the only rated card: no spread there.
    expect(facts.get(ids()[2])?.limitedScore).toBeNull();
    expect(facts.get(ids()[0])?.limitedScore).toBeGreaterThan(1);
  });

  it("gives every card null when its set has no ratings", async () => {
    const facts = await drizzleDraftCatalog(db).cardFacts(ids(), SetCode.of("FDN"));
    expect([...facts.values()].every((each) => each.limitedScore === null)).toBe(true);
  });
});
