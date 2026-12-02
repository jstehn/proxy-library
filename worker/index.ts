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
} from "./commands/sync";
import { createLogger } from "@/shared/logger";
import { createWorkerContainer } from "./container";
import { print } from "./print";

const logger = createLogger("worker");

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
process.on("unhandledRejection", (reason) => exitAfter("unhandled promise rejection", reason));
process.on("uncaughtException", (error) => exitAfter("uncaught exception", error));

main(process.argv[2]).catch((error: unknown) => exitAfter("worker command failed", error));
