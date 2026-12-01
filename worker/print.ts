// A one-off command's report, for the person who ran it (`pnpm worker check-packs`): plain text on
// stdout, not a log line. Things that happen while the worker runs on its own (the `schedule`
// loop, failures) go through the logger instead, so they have a level and their context
// (design doc 78).
export function print(text: string): void {
  process.stdout.write(`${text}\n`);
}
