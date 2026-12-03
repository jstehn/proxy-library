import { readFile } from "node:fs/promises";
import { join } from "node:path";
import fontkit from "@pdf-lib/fontkit";
import {
  closePath,
  fill,
  lineTo,
  moveTo,
  popGraphicsState,
  pushGraphicsState,
  rgb,
  setFillingRgbColor,
  type Color,
  type PDFDocument,
  type PDFFont,
  type PDFPage,
} from "pdf-lib";
import { costSymbols, symbolArt, type SymbolArt } from "@/modules/decks/core/client";

// Draws graphical MTG mana pips inside a pdf-lib deck guide using the bundled `mana-font` TTF
// (SIL OFL 1.1) and `symbolArt` from decks/core/client (design doc 79).

const MANA_FONT_PATH = join(process.cwd(), "node_modules", "mana-font", "fonts", "mana.ttf");

let cachedManaFont: Promise<Uint8Array> | null = null;

/** Reads and caches the bundled `mana.ttf` bytes from node_modules. */
export function readGuideManaFont(): Promise<Uint8Array> {
  if (cachedManaFont === null) {
    cachedManaFont = readFile(MANA_FONT_PATH).then((buffer) => new Uint8Array(buffer));
  }
  return cachedManaFont;
}

const INK = rgb(0x11 / 255, 0x11 / 255, 0x11 / 255);
const FALLBACK_BG = rgb(0xbe / 255, 0xb9 / 255, 0xb2 / 255);

function hexColor(hex: string): Color {
  const value = Number.parseInt(hex.slice(1), 16);
  return rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

function rgbParts(value: Color): [number, number, number] {
  if (value.type !== "RGB") return [0, 0, 0];
  return [value.red, value.green, value.blue];
}

function lowerRightHalf(x: number, y: number, radius: number): { x: number; y: number }[] {
  const steps = 20;
  return Array.from({ length: steps + 1 }, (_, step) => {
    const angle = Math.PI / 4 - (Math.PI * step) / steps;
    return { x: x + radius * Math.cos(angle), y: y + radius * Math.sin(angle) };
  });
}

function drawPolygon(page: PDFPage, points: readonly { x: number; y: number }[], fillColor: Color) {
  const [first, ...rest] = points;
  if (first === undefined) return;
  page.pushOperators(
    pushGraphicsState(),
    setFillingRgbColor(...rgbParts(fillColor)),
    moveTo(first.x, first.y),
    ...rest.map((point) => lineTo(point.x, point.y)),
    closePath(),
    fill(),
    popGraphicsState(),
  );
}

export type ManaPipPainter = Readonly<{
  /** Total horizontal width of a mana cost string (e.g. "{2}{U}{U}") at the given pip diameter. */
  measureCost(manaCost: string, diameter: number, gap?: number): number;
  /** Draws a mana cost string left-to-right starting at leftX, vertically centered at centerY. */
  drawCost(
    page: PDFPage,
    manaCost: string,
    leftX: number,
    centerY: number,
    diameter: number,
    gap?: number,
  ): void;
  /** Draws a single mana symbol (e.g. "W", "2", "U/B") centered at (centerX, centerY). */
  drawSymbol(
    page: PDFPage,
    symbol: string,
    centerX: number,
    centerY: number,
    diameter: number,
  ): void;
}>;

/** Embeds `mana.ttf` once into `document` and returns a painter for crisp mana pips. */
export async function makeManaPipPainter(
  document: PDFDocument,
  manaFontBytes: Uint8Array,
  fallbackBoldFont: PDFFont,
): Promise<ManaPipPainter> {
  document.registerFontkit(fontkit);
  const manaFont = await document.embedFont(manaFontBytes, { subset: true });
  const outlines = fontkit.create(manaFontBytes);

  function drawGlyph(
    page: PDFPage,
    character: string,
    centerX: number,
    centerY: number,
    requestedSize: number,
    maxWidth: number,
    inkColor: Color,
  ) {
    const outline = outlines.glyphForCodePoint(character.codePointAt(0) ?? 0);
    const { minX, maxX, minY, maxY } = outline.bbox;
    const inkWidth = ((maxX - minX) / outlines.unitsPerEm) * requestedSize;
    const size = inkWidth > maxWidth ? (requestedSize * maxWidth) / inkWidth : requestedSize;
    const scale = size / outlines.unitsPerEm;
    page.drawText(character, {
      x: centerX - ((minX + maxX) / 2) * scale,
      y: centerY - ((minY + maxY) / 2) * scale,
      size,
      font: manaFont,
      color: inkColor,
    });
  }

  function drawSymbol(
    page: PDFPage,
    symbol: string,
    centerX: number,
    centerY: number,
    diameter: number,
  ) {
    const art: SymbolArt | null = symbolArt(symbol);
    const radius = diameter / 2;
    const em = diameter / 1.3;

    // Subtle bottom-left shadow matching mana-font's .ms-shadow styling.
    page.drawCircle({ x: centerX - 0.05 * em, y: centerY - 0.06 * em, size: radius, color: INK });

    if (art === null) {
      page.drawCircle({ x: centerX, y: centerY, size: radius, color: FALLBACK_BG });
      const label = symbol.replace(/[^\x20-\x7e]/g, "");
      const size = em * 0.65;
      const width = fallbackBoldFont.widthOfTextAtSize(label, size);
      page.drawText(label, {
        x: centerX - width / 2,
        y: centerY - size * 0.36,
        size,
        font: fallbackBoldFont,
        color: INK,
      });
      return;
    }

    if (art.kind === "single") {
      page.drawCircle({ x: centerX, y: centerY, size: radius, color: hexColor(art.background) });
      drawGlyph(
        page,
        art.glyph,
        centerX,
        centerY,
        em * art.scale,
        diameter * 0.8,
        hexColor(art.foreground),
      );
      return;
    }

    // Hybrid split pip: top-left one color, bottom-right the other, smaller glyph in each half.
    page.drawCircle({ x: centerX, y: centerY, size: radius, color: hexColor(art.backgrounds[0]) });
    drawPolygon(page, lowerRightHalf(centerX, centerY, radius), hexColor(art.backgrounds[1]));
    const small = em * 0.55 * art.scale;
    const offset = radius * 0.42;
    drawGlyph(
      page,
      art.glyphs[0],
      centerX - offset,
      centerY + offset,
      small,
      radius * 0.8,
      hexColor(art.foreground),
    );
    drawGlyph(
      page,
      art.glyphs[1],
      centerX + offset,
      centerY - offset,
      small,
      radius * 0.8,
      hexColor(art.foreground),
    );
  }

  function measureCost(manaCost: string, diameter: number, gap = 1.6): number {
    const symbols = costSymbols(manaCost);
    if (symbols.length === 0) return 0;
    return symbols.length * diameter + (symbols.length - 1) * gap;
  }

  function drawCost(
    page: PDFPage,
    manaCost: string,
    leftX: number,
    centerY: number,
    diameter: number,
    gap = 1.6,
  ) {
    const symbols = costSymbols(manaCost);
    let cursorX = leftX + diameter / 2;
    for (const symbol of symbols) {
      drawSymbol(page, symbol, cursorX, centerY, diameter);
      cursorX += diameter + gap;
    }
  }

  return { measureCost, drawCost, drawSymbol };
}
