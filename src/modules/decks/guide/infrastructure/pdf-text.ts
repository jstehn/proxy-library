import type { PDFFont } from "pdf-lib";

// WinAnsi text sanitization, word-wrapping, and clipping helpers for pdf-lib (design doc 79).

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

export function wrapText(
  font: PDFFont,
  text: string,
  fontSize: number,
  maxWidth: number,
): string[] {
  const clean = safeText(font, text).replace(/\s+/g, " ").trim();
  if (clean === "") return [];
  const words = clean.split(" ");
  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current === "" ? word : `${current} ${word}`;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || current === "") {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current !== "") lines.push(current);
  return lines;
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
