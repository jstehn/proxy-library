import { print } from "../print";
import { runMigrations } from "@/shared/db";
import { optionalLimit, type Command } from "./command";

export const health: Command = async (container) => {
  const result = await container.checkHealth();
  if (!result.ok) throw new Error(`unhealthy: ${result.error.message}`);
  print(`healthy ${JSON.stringify(result.value)}`);
};

export const migrate: Command = async (container) => {
  const applied = await runMigrations(container.db);
  print(applied ? "migrations applied" : "no migrations to apply yet");
};

/**
 * `pnpm worker sync [prices|full]`: run a catalog sync now and print what it did.
 * `pnpm worker sync features` only works out the card features that are missing or out of date.
 */
export const sync: Command = async (container) => {
  if (process.argv[3] === "features") {
    const computed = await container.catalog.featuresPass();
    print(`${computed} oracle cards' features worked out`);
    return;
  }
  const kind = process.argv[3] === "full" ? "full" : "prices";
  const { catalog } = container;
  // Queue it like the admin button does (unless something is already waiting), then run it.
  // Don't call recoverInterruptedRuns() here: a live scheduled sync may be running in another process.
  await catalog.queueSync(kind);
  print(`running ${kind} sync…`);
  const result = await catalog.runNextQueuedSync();
  print(JSON.stringify(result, null, 2));
  if (result?.status === "failed") process.exitCode = 1;
};

/**
 * `pnpm worker value-products`: value every sealed product's contents from today's prices now,
 * for the resale floor (design doc 27). The schedule does this after each sync by itself.
 */
export const valueProducts: Command = async (container) => {
  const report = await container.store.valueProducts();
  print(report === null ? "no prices yet: nothing to value" : JSON.stringify(report));
};

/**
 * `pnpm worker embed-cards [limit]`: compute and store frozen text embeddings for oracle cards
 * missing or with an outdated `(model, textVersion)` in `card_embeddings` (design doc 53).
 */
export const embedCards: Command = async (container) => {
  print(JSON.stringify(await container.catalog.embedCards({ limit: optionalLimit() })));
};

/**
 * `pnpm worker sync-edhrec [limit]`: fetch EDHREC community data for missing/stale commanders
 * (design doc 45).
 */
export const syncEdhrec: Command = async (container) => {
  print(JSON.stringify(await container.catalog.syncEdhrec({ limit: optionalLimit() })));
};

/**
 * `pnpm worker sync-rules [--force]`: fetch, parse, and embed Wizards' official
 * Comprehensive Rules into `comprehensive_rules` (design doc 60).
 */
export const syncRules: Command = async (container) => {
  const force = process.argv.includes("--force");
  print(JSON.stringify(await container.catalog.syncComprehensiveRules({ force })));
};

/**
 * `pnpm worker sync-limited-ratings <EXPANSION> [SET] [--trad]`: one set's 17Lands GIH WR from
 * their public game data dump (design doc 77, ADR 0032). EXPANSION is 17Lands' code; SET is ours
 * when it differs. `--trad` reads Traditional Draft games instead of Premier Draft. By hand only:
 * each run downloads one large file.
 */
export const syncLimitedRatings: Command = async (container) => {
  const [expansion, setCode] = process.argv.slice(3).filter((arg) => !arg.startsWith("--"));
  if (expansion === undefined) {
    throw new Error("usage: pnpm worker sync-limited-ratings <EXPANSION> [SET] [--trad]");
  }
  const format = process.argv.includes("--trad") ? "TradDraft" : "PremierDraft";
  const summary = await container.catalog.syncLimitedRatings({ expansion, setCode, format });
  print(JSON.stringify(summary));
};

/**
 * `pnpm worker sync-spellbook [--force]`: refresh Commander Spellbook two-card combos
 * (`spellbook_two_card_combos`, ADR 0025).
 */
export const syncSpellbook: Command = async (container) => {
  const force = process.argv.includes("--force");
  print(JSON.stringify(await container.catalog.syncSpellbookCombos({ force })));
};

/**
 * `pnpm worker warm-images [limit]`: pre-populate the disk cache with small card images for
 * enabled sets, newest set first.
 */
export const warmImages: Command = async (container) => {
  print(JSON.stringify(await container.catalog.warmCardImages({ limit: optionalLimit() })));
};
