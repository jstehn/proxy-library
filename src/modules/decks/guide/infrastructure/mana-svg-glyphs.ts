import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { ManaGlyphPath } from "../domain/render-html";

// Reads vector glyph paths from the installed `mana-font` package's `mana.svg` (SIL OFL 1.1)
// so standalone HTML exports embed ONLY the SVG <symbol> paths actually used on that page
// (~5-8 KB instead of the full 184 KB font, 100% offline, zero JS, auto-updated on redeploy).

const MANA_SVG_PATH = join(process.cwd(), "node_modules", "mana-font", "fonts", "mana.svg");

let cachedGlyphs: Promise<ReadonlyMap<string, ManaGlyphPath>> | null = null;

/** Parses `<glyph unicode="&#x....;" horiz-adv-x="..." d="..." />` entries from `mana.svg`. */
export function parseManaSvgGlyphs(svgSource: string): ReadonlyMap<string, ManaGlyphPath> {
  const glyphs = new Map<string, ManaGlyphPath>();
  const pattern = /<glyph\s+([^>]+?)\/>/g;
  for (const match of svgSource.matchAll(pattern)) {
    const attributes = match[1] ?? "";
    const unicodeMatch = /unicode="&#x([0-9a-fA-F]+);"/.exec(attributes);
    const pathMatch = /\bd="([^"]+)"/.exec(attributes);
    if (unicodeMatch?.[1] === undefined || pathMatch?.[1] === undefined) continue;
    const advanceMatch = /horiz-adv-x="(\d+)"/.exec(attributes);
    const character = String.fromCodePoint(Number.parseInt(unicodeMatch[1], 16));
    const advance = advanceMatch?.[1] !== undefined ? Number.parseInt(advanceMatch[1], 10) : 1024;
    glyphs.set(character, { d: pathMatch[1], advance });
  }
  return glyphs;
}

/** Reads and caches all vector glyph paths from `node_modules/mana-font/fonts/mana.svg`. */
export function readManaSvgGlyphs(): Promise<ReadonlyMap<string, ManaGlyphPath>> {
  if (cachedGlyphs === null) {
    cachedGlyphs = readFile(MANA_SVG_PATH, "utf8").then(parseManaSvgGlyphs);
  }
  return cachedGlyphs;
}
