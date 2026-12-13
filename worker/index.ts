// Worker entry point: `pnpm worker <command>`. Each command lives in worker/commands/.
import { checkCommanders, checkPacks, checkProducts } from "./commands/checks";
import type { Command } from "./commands/command";
import { draftTimers, schedule } from "./commands/schedule";
import {
  embedCards,
  health,
  migrate,
  sync,
  syncEdhrec,
  syncLimitedRatings,
  syncRules,
  syncSpellbook,
  valueProducts,
  warmImages,
} from "./commands/sync";
import { createLogger } from "@/shared/logger";
import { createWorkerContainer, type WorkerContainer } from "./container";
import { print } from "./print";

const logger = createLogger("worker");
// How long a crashing worker waits for its queued errors to be stored before it exits anyway.
const CRASH_FLUSH_MS = 5_000;

/** The running command's container: a crash stores its error through it before exiting. */
let running: WorkerContainer | null = null;

const COMMANDS: Record<string, Command> = {
  health,
  migrate,
  sync,
  "value-products": valueProducts,
  "embed-cards": embedCards,
  "sync-edhrec": syncEdhrec,
  "sync-rules": syncRules,
  "sync-spellbook": syncSpellbook,
  "sync-limited-ratings": syncLimitedRatings,
  "warm-images": warmImages,
  "check-packs": checkPacks,
  "check-products": checkProducts,
  "check-commanders": checkCommanders,
  schedule,
  "draft-timers": draftTimers,
};

async function main(name: string | undefined) {
  const command = name === undefined ? undefined : COMMANDS[name];
  if (command === undefined) {
    print(`usage: pnpm worker <${Object.keys(COMMANDS).join("|")}>`);
    process.exitCode = 1;
    return;
  }
  const container = createWorkerContainer();
  running = container;
  try {
    await command(container);
  } catch (error) {
    // Stored as an error group; `close` below writes it before the process exits.
    container.errorRecorder.capture(error, {
      source: "worker",
      label: `command:${name}`,
      requestId: null,
      userId: null,
      path: null,
    });
    throw error;
  } finally {
    running = null;
    await container.close();
  }
}

// A worker that hit an error it can't handle exits non-zero, so Docker restarts it (design doc 78,
// invariant 9). Before this, a failed sync loop closed the database pool while the draft-timer
// loop kept the process alive, failing every 5 seconds and never restarting.
function exitAfter(message: string, error: unknown): never {
  logger.error(message, { command: process.argv[2], error });
  process.exit(1);
}

/**
 * A crash outside any job's `catch`: stored as an error group too, and so are the errors still
 * queued (a draft timer that failed a second ago), before the process exits.
 */
function crash(message: string, error: unknown): void {
  const container = running;
  if (container === null) exitAfter(message, error);
  container.errorRecorder.capture(error, {
    source: "worker",
    label: `crash:${process.argv[2] ?? "worker"}`,
    requestId: null,
    userId: null,
    path: null,
  });
  logger.error(message, { command: process.argv[2], error });
  const waited = new Promise<void>((resolve) => setTimeout(resolve, CRASH_FLUSH_MS));
  void Promise.race([container.errorRecorder.flush(), waited]).finally(() => process.exit(1));
}
process.on("unhandledRejection", (reason) => crash("unhandled promise rejection", reason));
process.on("uncaughtException", (error) => crash("uncaught exception", error));

main(process.argv[2]).catch((error: unknown) => exitAfter("worker command failed", error));
