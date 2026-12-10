import type { Color, PDFFont, PDFPage } from "pdf-lib";
import { splitSymbols, symbolArt, type PrimerInline } from "@/modules/decks/core/client";
import type { ManaPipPainter } from "./pdf-mana-pips";

// WinAnsi text sanitization, rich inline mana tokenization, wrapping, and clipping for pdf-lib
// (design doc 79).

const WIN_ANSI_FALLBACKS: Readonly<Record<string, string>> = {
  "—": "--",
  "–": "-",
  "−": "-",
  "•": "-",
  "·": "|",
  "…": "...",
  "“": '"',
  "”": '"',
  "‘": "'",
  "’": "'",
  "∞": "oo",
  "½": "1/2",
  "★": "*",
};

/** Replaces characters Helvetica (WinAnsi) cannot encode with clean ASCII stand-ins. */
export function safeText(font: PDFFont, text: string): string {
  let output = "";
  for (const character of text) {
    try {
      font.encodeText(character);
      output += character;
    } catch {
      output +=
        WIN_ANSI_FALLBACKS[character] ?? character.normalize("NFKD").replace(/[^\x20-\x7e]/g, "");
    }
  }
  return output;
}

export function clipText(font: PDFFont, text: string, fontSize: number, maxWidth: number): string {
  const clean = safeText(font, text);
  if (font.widthOfTextAtSize(clean, fontSize) <= maxWidth) return clean;
  let clipped = clean;
  while (clipped.length > 4 && font.widthOfTextAtSize(`${clipped}...`, fontSize) > maxWidth) {
    clipped = clipped.slice(0, -1);
  }
  return `${clipped}...`;
}

export type RichPdfToken =
  | Readonly<{ kind: "text"; text: string; font: PDFFont; color: Color }>
  | Readonly<{ kind: "mana"; symbol: string }>;

/** Splits text into word tokens and valid inline MTG `{...}` mana symbol tokens. */
export function richTokensFromText(text: string, font: PDFFont, color: Color): RichPdfToken[] {
  const tokens: RichPdfToken[] = [];
  for (const run of splitSymbols(text)) {
    if (run.kind === "symbol" && symbolArt(run.symbol) !== null) {
      tokens.push({ kind: "mana", symbol: run.symbol });
      continue;
    }
    const raw = run.kind === "symbol" ? `{${run.symbol}}` : run.text;
    for (const piece of safeText(font, raw).split(/(\s+)/)) {
      if (piece !== "") tokens.push({ kind: "text", text: piece, font, color });
    }
  }
  return tokens;
}

/** Converts PrimerInline runs into wrapped-ready rich tokens with inline mana pips. */
export function richTokensFromPrimer(
  runs: readonly PrimerInline[],
  regular: PDFFont,
  bold: PDFFont,
  ink: Color,
  cardAccent: Color,
): RichPdfToken[] {
  const tokens: RichPdfToken[] = [];
  for (const run of runs) {
    if (run.kind === "card") {
      for (const piece of safeText(regular, run.name).split(/(\s+)/)) {
        if (piece !== "") {
          tokens.push({ kind: "text", text: piece, font: regular, color: cardAccent });
        }
      }
      continue;
    }
    if (run.kind === "link") {
      for (const piece of safeText(regular, run.label).split(/(\s+)/)) {
        if (piece !== "") {
          tokens.push({ kind: "text", text: piece, font: regular, color: cardAccent });
        }
      }
      continue;
    }
    if (run.kind === "code") {
      for (const piece of safeText(regular, run.text).split(/(\s+)/)) {
        if (piece !== "") {
          tokens.push({ kind: "text", text: piece, font: regular, color: ink });
        }
      }
      continue;
    }
    const font = run.kind === "bold" ? bold : regular;
    tokens.push(...richTokensFromText(run.text, font, ink));
  }
  return tokens;
}

/** Measures the width of one rich token at `fontSize` / `pipDiameter`. */
export function measureRichToken(
  token: RichPdfToken,
  fontSize: number,
  pipDiameter: number,
): number {
  if (token.kind === "mana") return pipDiameter + 1.4;
  return token.font.widthOfTextAtSize(token.text, fontSize);
}

/** Wraps rich tokens (text + inline mana pips) into lines that fit within `maxWidth`. */
export function wrapRichTokens(
  tokens: readonly RichPdfToken[],
  fontSize: number,
  pipDiameter: number,
  maxWidth: number,
): RichPdfToken[][] {
  const lines: RichPdfToken[][] = [];
  let currentLine: RichPdfToken[] = [];
  let currentWidth = 0;

  for (const token of tokens) {
    const isSpace = token.kind === "text" && /^\s+$/.test(token.text);
    if (currentLine.length === 0 && isSpace) continue;
    const width = measureRichToken(token, fontSize, pipDiameter);
    if (currentWidth + width > maxWidth && currentLine.length > 0) {
      lines.push(currentLine);
      currentLine = isSpace ? [] : [token];
      currentWidth = currentLine.length === 0 ? 0 : width;
    } else {
      currentLine.push(token);
      currentWidth += width;
    }
  }
  if (currentLine.length > 0) lines.push(currentLine);
  return lines;
}

/** Draws one wrapped line of mixed text and inline mana pips onto `page`. */
export function paintRichLine(
  page: PDFPage,
  manaPips: ManaPipPainter,
  tokens: readonly RichPdfToken[],
  startX: number,
  baselineY: number,
  fontSize: number,
  pipDiameter: number,
): void {
  let x = startX;
  for (const token of tokens) {
    if (token.kind === "mana") {
      manaPips.drawSymbol(
        page,
        token.symbol,
        x + pipDiameter / 2 + 0.5,
        baselineY + fontSize * 0.34,
        pipDiameter,
      );
    } else {
      page.drawText(token.text, {
        x,
        y: baselineY,
        size: fontSize,
        font: token.font,
        color: token.color,
      });
    }
    x += measureRichToken(token, fontSize, pipDiameter);
  }
}
