// Which errors are "the same" (design doc 78, §3). Two occurrences share a fingerprint when they
// have the same type, the same Postgres code and constraint, and were thrown from the same three
// functions in our own code. Line numbers are left out, so a deploy that shifts lines keeps the
// group, and ids are left out, so the same bug on two decks is one group.
import type { Brand } from "@/shared/kernel";
import type { CapturedError } from "./captured-error";

export type Fingerprint = Brand<string, "Fingerprint">;

export const Fingerprint = {
  /** Trusts the text: for values read back from the database or a page's address. */
  of: (text: string) => text as Fingerprint,
};

const FRAMES_USED = 3;
const FNV_OFFSET = BigInt("0xcbf29ce484222325");
const FNV_PRIME = BigInt("0x100000001b3");
const SIXTY_FOUR_BITS = BigInt("0xffffffffffffffff");
// `at deckBuilder (/app/src/modules/decks/x.ts:12:5)` or `at /app/worker/index.ts:3:1`.
const FRAME = /^\s+at (?:async )?(?:(.+?) \()?(.+?)(?::\d+:\d+)?\)?$/;
// Our own code: a path inside `src/` or `worker/`, not a dependency's.
const OWN_FILE = /(?:^|[/\\])((?:src|worker)[/\\].+)$/;

/** The top frames thrown from our own code, as `src/modules/decks/x.ts#deckBuilder`. */
export function ownFrames(stack: string | null): string[] {
  if (stack === null) return [];
  const frames: string[] = [];
  for (const line of stack.split("\n")) {
    const match = FRAME.exec(line);
    const file = match?.[2];
    if (file === undefined || file.includes("node_modules")) continue;
    const own = OWN_FILE.exec(file)?.[1];
    if (own === undefined) continue;
    frames.push(`${own.replaceAll("\\", "/")}#${match?.[1] ?? "<anonymous>"}`);
    if (frames.length === FRAMES_USED) break;
  }
  return frames;
}

/**
 * FNV-1a, 64 bits, as 16 hex characters: a small, stable hash written out here because the domain
 * layer doesn't use Node's `crypto`. It only has to tell a few hundred groups apart.
 */
function hash(text: string): string {
  // `BigInt("0x…")` rather than `0x…n` literals: the TypeScript target predates them.
  let value = FNV_OFFSET;
  for (const character of text) {
    value ^= BigInt(character.codePointAt(0) ?? 0);
    value = (value * FNV_PRIME) & SIXTY_FOUR_BITS;
  }
  return value.toString(16).padStart(16, "0");
}

/**
 * The fingerprint of a captured error. `label` is the operation it happened in
 * (`action:buySingle`, `job:sync`): when the stack has none of our own frames (a bundled or
 * minified build), the operation and the normalized message tell groups apart instead.
 */
export function fingerprintOf(captured: CapturedError, label: string): Fingerprint {
  const frames = ownFrames(captured.stack);
  const parts = [
    captured.source,
    captured.name,
    captured.postgres?.code ?? "",
    captured.postgres?.constraint ?? "",
    ...(frames.length > 0 ? frames : [captured.message, label]),
  ];
  return Fingerprint.of(hash(parts.join("\n")));
}
