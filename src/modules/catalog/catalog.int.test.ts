// The catalog use cases against real Postgres, with recorded fixtures instead of the network.
import { testActor } from "@/modules/accounts/testing/actors";
import { sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "@/modules/accounts";
import { loadConfig } from "@/shared/config";
import { createDatabase, makeDrizzleUnitOfWork } from "@/shared/db";
import { err } from "@/shared/kernel";
import { manualClock, recordingLogger } from "@/shared/kernel/testing";
import { makeCatalog, PrintingId, SetCode, type MtgjsonGateway } from "@/modules/catalog";
import { fakeImageFetcher, inMemoryImageStore } from "@/modules/catalog/cards/testing/fakes";
import {
  drizzleArtworkRepository,
  drizzleCardFeatureStore,
  drizzleCatalogRepository,
  drizzleSyncRunRepository,
  fixtureMtgjsonGateway,
  fixtureScryfallGateway,
  fixtureWpnGateway,
  memoryArtworkStore,
} from "@/modules/catalog/infrastructure";

const { db, close } = createDatabase(loadConfig().databaseUrl);
afterAll(close);

const admin = testActor({
  name: "admin",
  displayName: "Admin" as Actor["displayName"],
  isAdmin: true,
});

let clock: ReturnType<typeof manualClock>;
let mtgjson: ReturnType<typeof fixtureMtgjsonGateway>;
let images: ReturnType<typeof inMemoryImageStore>;
let imageFetcher: ReturnType<typeof fakeImageFetcher>;
let wpn: ReturnType<typeof fixtureWpnGateway>;
let artworkFiles: ReturnType<typeof memoryArtworkStore>;

function buildCatalog(gateway: MtgjsonGateway = mtgjson, ownedForReal: string[] = []) {
  return makeCatalog({
    extraPricedPrintings: { printingIds: async () => ownedForReal.map(PrintingId.of) },
    unitOfWork: makeDrizzleUnitOfWork(db, (transaction) => ({
      catalog: drizzleCatalogRepository(transaction),
      syncRuns: drizzleSyncRunRepository(transaction),
      artwork: drizzleArtworkRepository(transaction),
      cardFeatures: drizzleCardFeatureStore(transaction),
    })),
    mtgjson: gateway,
    scryfall: fixtureScryfallGateway(),
    images,
    imageFetcher,
    wpn,
    artworkFiles,
    clock,
    logger: recordingLogger(),
    syncTime: { hour: 4, minute: 0 },
  });
}

async function countRows(table: string): Promise<number> {
  const result = await db.execute<{ total: number }>(
    sql.raw(`select count(*)::int as total from ${table}`),
  );
  return result.rows[0].total;
}

beforeEach(async () => {
  await db.execute(
    sql`truncate sync_runs, price_snapshots, deck_lists, sealed_products, booster_configs, printings, card_sets, artwork_files, card_features cascade`,
  );
  clock = manualClock("2026-09-27T12:00:00Z");
  mtgjson = fixtureMtgjsonGateway();
  wpn = fixtureWpnGateway();
  artworkFiles = memoryArtworkStore();
  images = inMemoryImageStore();
  imageFetcher = fakeImageFetcher();
});

describe("the first sync", () => {
  it("enables expansion, core and Commander sets, imports supporting sets first, and prices everything", async () => {
    const summary = await buildCatalog().runSync("prices");

    // Only paper sets are listed: YBLB (online-only Alchemy) is left out.
    expect(summary.setsInList).toBe(5);
    // Rule 13: an expansion, a Commander set and a core set; not SPG (a masterpiece set).
    expect(summary.enabledByDefault).toEqual(["BLB", "BLC", "FDN"]);
    expect(summary.enabledAsCompanions).toEqual([]);
    expect(summary.importedSupportingSets).toEqual(["SPG"]);
    expect(summary.importedSets).toEqual(["BLB", "BLC", "FDN"]); // FDN's fixture is empty
    // Design doc 16: every other paper set's printings, for real collections.
    expect(summary.importedReferenceSets).toEqual(["PBLB"]);
    expect(summary.failedSets).toEqual([]);
    expect(summary.leftOut).toEqual([]);
    expect(summary.skippedDigital).toEqual({
      printings: 1,
      boosterTypes: ["BLB: play-arena"],
      products: ["BLB: Bloomburrow MTGO Redemption"],
      decks: ["BLB: Bloomburrow Redemption"],
    });

    // Wick has no Scryfall entry: unpriced. PBLB's two promos are reference printings: unpriced.
    expect(await countRows("printings")).toBe(29 + 2 + 2);
    expect(await countRows("booster_configs")).toBe(1);
    expect(await countRows("sealed_products")).toBe(5);
    expect(await countRows("deck_lists")).toBe(2);
    expect(summary.pricedPrintings).toBe(30);
    expect(await countRows("price_snapshots")).toBe(summary.priceSnapshots);

    const sets = await db.execute<{ code: string; is_enabled: boolean; is_supporting: boolean }>(
      sql`select code, is_enabled, is_supporting from card_sets order by code`,
    );
    expect(sets.rows).toEqual([
      { code: "BLB", is_enabled: true, is_supporting: false },
      { code: "BLC", is_enabled: true, is_supporting: false },
      { code: "FDN", is_enabled: true, is_supporting: false },
      { code: "PBLB", is_enabled: false, is_supporting: false },
      { code: "SPG", is_enabled: false, is_supporting: true },
    ]);
  });

  it("stores every oracle card's role tags and themes with its features (design doc 66)", async () => {
    const catalog = buildCatalog();
    const summary = await catalog.runSync("prices");
    expect(summary.featuresComputed).toBeGreaterThan(0);

    const banishingLight = await db.execute<{ role_tags: string[]; theme_tags: string[] }>(sql`
      select f.role_tags, f.theme_tags from printings p join card_features f on f.oracle_id = p.oracle_id
       where p.name = 'Banishing Light' limit 1
    `);
    expect(banishingLight.rows[0]).toEqual({
      role_tags: ["removal"],
      theme_tags: ["enchantments"],
    });

    // Nothing to do until the recognizers change; then everything is worked out again.
    expect(await catalog.featuresPass()).toBe(0);
  });

  it("stores bracket flags from text, and Game Changers from every Scryfall pass (design doc 31)", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    const flagged = await db.execute<{ flagged: number }>(sql`
      select (select count(*) from printings where is_game_changer)::int
           + (select count(*) from card_features where cardinality(bracket_flags) > 0)::int
             as flagged
    `);
    expect(flagged.rows[0].flagged).toBe(0); // no Bloomburrow card counts against a bracket

    // Text flags come from the features pass: give one printing Armageddon's text and work it out again.
    await db.execute(sql`
      update printings
         set faces = jsonb_set(faces, '{0,text}', '"Destroy all lands."')
       where name = 'Agate Assault'
    `);
    await db.execute(sql`
      update card_features set features_version = 0
       where oracle_id = (select oracle_id from printings where name = 'Agate Assault' limit 1)
    `);
    expect(await catalog.featuresPass()).toBeGreaterThan(0);
    const armageddon = await db.execute<{ bracket_flags: string[] }>(sql`
      select f.bracket_flags from printings p join card_features f on f.oracle_id = p.oracle_id
       where p.name = 'Agate Assault' limit 1
    `);
    expect(armageddon.rows[0].bracket_flags).toEqual(["landDenial"]);

    // Game Changer status is rewritten by each Scryfall pass, so a change to Wizards' list shows
    // the next night without re-tagging: the fixture says Banishing Light isn't one.
    await db.execute(
      sql`update printings set is_game_changer = true where name = 'Banishing Light'`,
    );
    await catalog.runSync("prices");
    const banishingLight = await db.execute<{ is_game_changer: boolean }>(sql`
      select bool_or(is_game_changer) as is_game_changer from printings where name = 'Banishing Light'
    `);
    expect(banishingLight.rows[0].is_game_changer).toBe(false);
  });

  it("stores images and legalities from Scryfall on each printing", async () => {
    await buildCatalog().runSync("prices");
    const rows = await db.execute<{ with_images: number }>(
      sql`select count(*)::int as with_images from printings where image_uris is not null`,
    );
    expect(rows.rows[0].with_images).toBe(32);
  });

  it("prices a printing that exists only in another language, but never swaps in a translation", async () => {
    await buildCatalog().runSync("prices");
    // A (synthetic) Japanese-only Beza: Scryfall lists it only as lang "ja" (rule 8).
    const japanese = await db.execute<{ has_images: boolean; foil_cents: number | null }>(sql`
      select p.image_uris is not null as has_images,
             (select s.usd_cents from price_snapshots s
               where s.printing_id = p.id and s.finish = 'foil')::int as foil_cents
        from printings p where p.scryfall_id = '00000000-7a9a-4000-8000-0000000000bb'
    `);
    expect(japanese.rows).toEqual([{ has_images: true, foil_cents: 480 }]);
    // The Spanish copy of the English Beza has its own Scryfall id, so it matches nothing.
    expect(await countRows("printings")).toBe(33);
  });
});

describe("running again", () => {
  it("is idempotent on the same day: no duplicate printings or snapshots", async () => {
    const catalog = buildCatalog();
    const first = await catalog.runSync("prices");
    const second = await catalog.runSync("prices");
    expect(second.importedSets).toEqual([]); // already imported, same version
    expect(await countRows("printings")).toBe(33);
    expect(await countRows("price_snapshots")).toBe(first.priceSnapshots);
  });

  it("adds a new day's snapshots and keeps the old ones (ADR 0013)", async () => {
    const catalog = buildCatalog();
    const first = await catalog.runSync("prices");
    clock.advanceBy(24 * 60 * 60 * 1000);
    await catalog.runSync("prices");
    expect(await countRows("price_snapshots")).toBe(2 * first.priceSnapshots);
  });

  it("a prices run downloads no set files once they're imported; a full run re-imports them", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    mtgjson.downloads.length = 0;
    await catalog.runSync("prices");
    expect(mtgjson.downloads).toEqual([]);
    await catalog.runSync("full");
    expect(mtgjson.downloads).toEqual(["BLB", "SPG", "BLC", "FDN"]);
  });
});

describe("reference sets (design doc 16, section 7)", () => {
  /** The promo Beza from the PBLB fixture. */
  async function promoId(): Promise<string> {
    const result = await db.execute<{ id: string }>(
      sql`select id from printings where set_code = 'PBLB' and collector_number = '2p'`,
    );
    return result.rows[0].id;
  }

  it("imports a reference set's printings once, with images but no prices, and sells nothing from it", async () => {
    await buildCatalog().runSync("prices");
    const id = await promoId();
    const snapshots = await db.execute<{ total: number }>(
      sql`select count(*)::int as total from price_snapshots where printing_id = ${id}`,
    );
    expect(snapshots.rows[0].total).toBe(0);
    const printing = await db.execute<{ image_uris: unknown }>(
      sql`select image_uris from printings where id = ${id}`,
    );
    expect(printing.rows[0].image_uris).not.toBeNull();
    expect(await countRows("sealed_products")).toBe(5); // nothing from PBLB

    mtgjson.downloads.length = 0;
    await buildCatalog().runSync("full");
    expect(mtgjson.downloads).not.toContain("PBLB");
  });

  it("prices a reference printing once someone owns it for real", async () => {
    await buildCatalog().runSync("prices");
    const id = await promoId();
    clock.advanceBy(24 * 60 * 60 * 1000);
    await buildCatalog(mtgjson, [id]).runSync("prices");
    const snapshots = await db.execute<{ finish: string }>(
      sql`select finish from price_snapshots where printing_id = ${id} order by finish`,
    );
    expect(snapshots.rows.map((row) => row.finish)).toEqual(["foil", "nonfoil"]);
  });
});

describe("rule 5: nothing may refer to a missing card", () => {
  it("leaves out (and reports) what refers to a supporting set that isn't available", async () => {
    const withoutSpg = fixtureMtgjsonGateway({ hideSets: ["SPG"] });
    const summary = await buildCatalog(withoutSpg).runSync("prices");
    expect(summary.importedSets).toEqual(["BLB", "BLC", "FDN"]);
    expect(summary.leftOut[0]).toBe("BLB: booster play: sheet specialGuest has 2 unknown card(s)");
    expect(await countRows("booster_configs")).toBe(0);
    expect(await countRows("sealed_products")).toBe(1); // only the starter kit remains
  });
});

describe("the sync queue", () => {
  it("queues one run at a time and runs it, recording the summary", async () => {
    const catalog = buildCatalog();
    expect((await catalog.requestSync(admin, "full")).ok).toBe(true);
    expect(await catalog.requestSync(admin, "full")).toEqual(err({ kind: "SyncAlreadyQueued" }));

    const result = await catalog.runNextQueuedSync();
    expect(result?.status).toBe("succeeded");
    expect(await catalog.runNextQueuedSync()).toBeNull(); // queue empty

    const runs = await db.execute<{ status: string; imported: string }>(
      sql`select status, summary->>'importedSets' as imported from sync_runs`,
    );
    expect(runs.rows).toEqual([{ status: "succeeded", imported: '["BLB", "BLC", "FDN"]' }]);
  });

  it("marks a run left 'running' by a crash as failed", async () => {
    const catalog = buildCatalog();
    await catalog.requestSync(admin, "prices");
    await db.execute(sql`update sync_runs set status = 'running', started_at = now()`);
    expect(await catalog.recoverInterruptedRuns()).toBe(1);
  });

  it("queues the nightly run once it's due, and only once", async () => {
    clock.set(new Date(2026, 8, 27, 4, 30)); // 04:30 local time
    const catalog = buildCatalog();
    expect(await catalog.queueNightlyIfDue()).toBe(true);
    expect(await catalog.queueNightlyIfDue()).toBe(false); // already queued
    await catalog.runNextQueuedSync();
    expect(await catalog.queueNightlyIfDue()).toBe(false); // today's has run
  });

  it("is admin-only", async () => {
    const player = { ...admin, isAdmin: false };
    expect(await buildCatalog().requestSync(player, "full")).toEqual(err({ kind: "Forbidden" }));
  });
});

describe("enabling sets", () => {
  it("enabling a set queues a sync to import it", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    // FDN as if an admin had turned it off before its first import.
    await db.execute(
      sql`update card_sets set is_enabled = false, imported_version = null where code = 'FDN'`,
    );
    await db.execute(sql`truncate sync_runs`);
    expect(
      (await catalog.setSetEnabled(admin, { code: SetCode.of("FDN"), enabled: true })).ok,
    ).toBe(true);
    expect(await countRows("sync_runs")).toBe(1);
    expect(await catalog.setSetEnabled(admin, { code: SetCode.of("ZZZ"), enabled: true })).toEqual(
      err({ kind: "SetNotFound" }),
    );
  });

  it("a later sync leaves a set an admin turned off alone (rule 13)", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    await catalog.setSetEnabled(admin, { code: SetCode.of("FDN"), enabled: false });
    const summary = await catalog.runSync("prices");
    expect(summary.enabledByDefault).toEqual([]);
    const fdn = await db.execute<{ is_enabled: boolean }>(
      sql`select is_enabled from card_sets where code = 'FDN'`,
    );
    expect(fdn.rows).toEqual([{ is_enabled: false }]);
  });

  it("'Enable Standard sets' adds only Standard sets that aren't enabled yet", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    await catalog.setSetEnabled(admin, { code: SetCode.of("BLB"), enabled: false });
    const enabled = await catalog.enableStandardSets(admin);
    expect(enabled.ok && enabled.value).toEqual(["BLB"]);
  });
});

describe("images", () => {
  it("fetches an image once, then serves it from the cache", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    const [row] = (
      await db.execute<{ id: string }>(
        sql`select id from printings where image_uris is not null limit 1`,
      )
    ).rows;
    const request = {
      printingId: PrintingId.of(row.id),
      size: "normal" as const,
      face: "front" as const,
    };

    const first = await catalog.imageFor(request);
    const second = await catalog.imageFor(request);
    expect(first.ok && second.ok).toBe(true);
    expect(imageFetcher.fetched).toHaveLength(1);
    expect(imageFetcher.fetched[0]).toMatch(/^https:\/\/cards\.scryfall\.io\/normal\//);
  });

  it("reports an unknown printing or a missing back face", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    const [row] = (
      await db.execute<{ id: string }>(
        sql`select id from printings where image_uris is not null limit 1`,
      )
    ).rows;
    expect(
      await catalog.imageFor({ printingId: PrintingId.of("nope"), size: "small", face: "front" }),
    ).toEqual(err({ kind: "ImageNotFound" }));
    expect(
      await catalog.imageFor({ printingId: PrintingId.of(row.id), size: "small", face: "back" }),
    ).toEqual(err({ kind: "ImageNotFound" }));
  });
});

describe("official photos, key art and details from WPN (design doc 13)", () => {
  const productId = async (name: string) =>
    (await db.execute<{ id: string }>(sql`select id from sealed_products where name = ${name}`))
      .rows[0].id;
  const links = async () =>
    (
      await db.execute<{ name: string; wpn_name: string | null; match: string; photo: string }>(sql`
        select sp.name, l.wpn_name, l.match, l.photo
          from product_wpn_links l join sealed_products sp on sp.id = l.product_id
         order by sp.name
      `)
    ).rows;

  it("reads each enabled set's page, links its products, and downloads every image", async () => {
    const summary = await buildCatalog().runSync("prices");

    expect(summary.artwork).toMatchObject({
      pagesRead: ["BLB (bloomburrow)"],
      noPage: ["FDN"], // no WPN page recorded for it
      unreadable: [],
      imageFailures: 0,
    });
    // Not BLC: a Commander set has no page. FDN's two possible addresses are both tried.
    expect(wpn.pagesRead).toEqual([
      "bloomburrow",
      "foundations",
      "magic-the-gathering-foundations",
    ]);
    expect(await links()).toEqual([
      {
        name: "Bloomburrow Bundle",
        wpn_name: "Bloomburrow Bundle",
        match: "by_kind",
        photo: "variants",
      },
      {
        name: "Bloomburrow Play Booster Box",
        wpn_name: "Bloomburrow Play Booster Display",
        match: "by_kind",
        photo: "variants",
      },
      {
        name: "Bloomburrow Play Booster Pack",
        wpn_name: "Bloomburrow Play Booster",
        match: "by_kind",
        photo: "variants",
      },
      {
        name: "Bloomburrow Starter Kit",
        wpn_name: "Bloomburrow Starter Kit",
        match: "by_kind",
        photo: "variants",
      },
    ]); // the case is never matched
    const images = await countRows("artwork_files");
    expect(images).toBe(summary.artwork.imagesDownloaded);
    expect(artworkFiles.keys).toHaveLength(images * 2); // two sizes each
    const [page] = (
      await db.execute<{ status: string; has_key_art: boolean }>(
        sql`select status, key_art is not null as has_key_art from wpn_pages where set_code = 'BLB'`,
      )
    ).rows;
    expect(page).toEqual({ status: "found", has_key_art: true });
  });

  it("doesn't read an old set's page again on a nightly run, or download images twice", async () => {
    await buildCatalog().runSync("prices");
    const second = await buildCatalog().runSync("prices");
    expect(second.artwork.pagesRead).toEqual([]); // Bloomburrow isn't settling
    expect(second.artwork.imagesDownloaded).toBe(0);
    const full = await buildCatalog().runSync("full");
    expect(full.artwork.pagesRead).toEqual(["BLB (bloomburrow)"]);
    expect(full.artwork.imagesDownloaded).toBe(0);
  });

  it("keeps an admin's choice when the page is read again", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    const bundle = await productId("Bloomburrow Bundle");

    expect(
      await catalog.choosePhoto(admin, { productId: bundle, wpnName: null, photoIndex: null }),
    ).toEqual({ ok: true, value: undefined });
    expect(
      await catalog.choosePhoto(admin, {
        productId: bundle,
        wpnName: "Bloomburrow Bundle",
        photoIndex: 9,
      }),
    ).toEqual(err({ kind: "PhotoNotOnPage" }));
    await catalog.runSync("full");
    expect((await links()).find((link) => link.name === "Bloomburrow Bundle")).toEqual({
      name: "Bloomburrow Bundle",
      wpn_name: null,
      match: "admin",
      photo: "none",
    });

    // Undoing it links the product automatically at the next read of the page.
    await catalog.clearPhotoChoice(admin, bundle);
    await db.execute(sql`delete from sync_runs where status = 'queued'`);
    await catalog.runSync("prices");
    expect((await links()).find((link) => link.name === "Bloomburrow Bundle")?.match).toBe(
      "by_kind",
    );
  });

  it("lets an admin pick a product's photo, and refuses a player", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    const bundle = await productId("Bloomburrow Bundle");
    const player = testActor({ name: "player" });

    expect(
      await catalog.choosePhoto(player, {
        productId: bundle,
        wpnName: "Bloomburrow Bundle",
        photoIndex: 0,
      }),
    ).toEqual(err({ kind: "Forbidden" }));
    expect((await links()).find((link) => link.name === "Bloomburrow Bundle")?.match).toBe(
      "by_kind",
    );

    expect(
      await catalog.choosePhoto(admin, {
        productId: bundle,
        wpnName: "Bloomburrow Bundle",
        photoIndex: 0,
      }),
    ).toEqual({ ok: true, value: undefined });
    expect((await links()).find((link) => link.name === "Bloomburrow Bundle")).toMatchObject({
      wpn_name: "Bloomburrow Bundle",
      match: "admin",
    });
    expect(
      await catalog.choosePhoto(admin, {
        productId: "no-such-product",
        wpnName: null,
        photoIndex: null,
      }),
    ).toEqual(err({ kind: "ProductNotFound" }));
  });

  it("lets an admin set a set's page slug, which queues a sync to read it", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    await db.execute(sql`delete from sync_runs`);

    expect(
      await catalog.setPageSlug(admin, { setCode: SetCode.of("FDN"), slug: "  Foundations-Set " }),
    ).toEqual({
      ok: true,
      value: undefined,
    });
    const page = async () =>
      (
        await db.execute<{ slug_override: string | null; status: string }>(
          sql`select slug_override, status from wpn_pages where set_code = 'FDN'`,
        )
      ).rows[0];
    expect(await page()).toEqual({ slug_override: "foundations-set", status: "no_page" });
    expect(await countRows("sync_runs")).toBe(1);

    // A second change doesn't queue a second run while one is waiting; an empty slug goes back to automatic.
    await catalog.setPageSlug(admin, { setCode: SetCode.of("FDN"), slug: "" });
    expect((await page()).slug_override).toBeNull();
    expect(await countRows("sync_runs")).toBe(1);
  });

  it("refuses a bad page slug, an unknown set and a player", async () => {
    const catalog = buildCatalog();
    await catalog.runSync("prices");
    const fdn = SetCode.of("FDN");

    expect(await catalog.setPageSlug(admin, { setCode: fdn, slug: "not a slug!" })).toEqual(
      err({ kind: "SlugInvalid" }),
    );
    expect(await catalog.setPageSlug(admin, { setCode: fdn, slug: "x".repeat(121) })).toEqual(
      err({ kind: "SlugInvalid" }),
    );
    expect(await catalog.setPageSlug(admin, { setCode: SetCode.of("ZZZ"), slug: "zzz" })).toEqual(
      err({ kind: "SetNotFound" }),
    );
    expect(
      await catalog.setPageSlug(testActor({ name: "player" }), {
        setCode: fdn,
        slug: "foundations",
      }),
    ).toEqual(err({ kind: "Forbidden" }));
    const overrides = await db.execute(
      sql`select 1 from wpn_pages where slug_override is not null`,
    );
    expect(overrides.rows).toEqual([]);
  });

  it("never fails the sync over a missing or changed page (generated art stays)", async () => {
    wpn = fixtureWpnGateway({ broken: ["bloomburrow"] });
    const summary = await buildCatalog().runSync("prices");
    expect(summary.failedSets).toEqual([]);
    expect(summary.artwork.unreadable).toEqual([
      { code: "BLB", error: "the page has no embedded data" },
    ]);
    expect(await links()).toEqual([]);
  });
});
