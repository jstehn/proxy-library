import { PDFDocument, rgb, StandardFonts, type Color, type PDFFont, type PDFPage } from "pdf-lib";
import { BRACKET_NAMES, type PrimerInline } from "@/modules/decks/core/client";
import type { GuidePdfRenderer } from "../application/ports";
import type { GuideCardEntry, GuideDocument } from "../domain/build-guide";
import type { GuidePaper } from "../domain/guide-options";
import { drawPdfGuideSection, type PdfGuideCanvas } from "./pdf-guide-sections";
import { makeManaPipPainter, readGuideManaFont, type ManaPipPainter } from "./pdf-mana-pips";
import { attachPdfOutlines, type PdfBookmarkTarget } from "./pdf-outlines";
import { clipText, safeText, wrapText } from "./pdf-text";

// Renders a canonical GuideDocument into a compact, paginated, bookmarked PDF with embedded
// mana pips (design doc 79). Uses a 2-column TOC and 2-column Deck List to keep large Commander
// guides compact for printing.

const PAGE_SIZES: Readonly<Record<GuidePaper, Readonly<{ width: number; height: number }>>> = {
  letter: { width: 612, height: 792 },
  a4: { width: 595.28, height: 841.89 },
};

const MARGIN_X = 38;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 40;
const COLUMN_GAP = 16;
const PIP_DIAMETER = 7.5;

const INK = rgb(0.1, 0.1, 0.12);
const MUTED = rgb(0.38, 0.38, 0.42);
const RULE_COLOR = rgb(0.82, 0.82, 0.85);
const CARD_ACCENT = rgb(0.12, 0.28, 0.55);

export type PdfLibGuideRendererDependencies = Readonly<{
  manaFont?: () => Promise<Uint8Array>;
}>;

export function pdfLibGuideRenderer(
  dependencies: PdfLibGuideRendererDependencies = {},
): GuidePdfRenderer {
  const { manaFont = readGuideManaFont } = dependencies;

  async function render(guide: GuideDocument, paper: GuidePaper): Promise<Uint8Array> {
    const size = PAGE_SIZES[paper];
    const contentWidth = size.width - MARGIN_X * 2;
    const columnWidth = (contentWidth - COLUMN_GAP) / 2;
    const pdfDocument = await PDFDocument.create();
    pdfDocument.setTitle(`${guide.deckName} — Deck Guide`);
    pdfDocument.setAuthor(guide.ownerName);
    pdfDocument.setCreator("Proxy Library");

    const regular = await pdfDocument.embedFont(StandardFonts.Helvetica);
    const bold = await pdfDocument.embedFont(StandardFonts.HelveticaBold);
    const italic = await pdfDocument.embedFont(StandardFonts.HelveticaOblique);
    const manaPips: ManaPipPainter = await makeManaPipPainter(pdfDocument, await manaFont(), bold);

    const pages: PDFPage[] = [];
    const bookmarks: PdfBookmarkTarget[] = [];
    let cursorY = size.height - MARGIN_TOP;
    let currentPage: PDFPage = addPage();

    function addPage(): PDFPage {
      const page = pdfDocument.addPage([size.width, size.height]);
      pages.push(page);
      cursorY = size.height - MARGIN_TOP;
      return page;
    }

    function ensureSpace(requiredHeight: number) {
      if (cursorY - requiredHeight < MARGIN_BOTTOM) {
        currentPage = addPage();
      }
    }

    function drawHorizontalRule(gapAbove = 3, gapBelow = 6) {
      cursorY -= gapAbove;
      ensureSpace(gapBelow + 2);
      currentPage.drawLine({
        start: { x: MARGIN_X, y: cursorY },
        end: { x: MARGIN_X + contentWidth, y: cursorY },
        thickness: 0.5,
        color: RULE_COLOR,
      });
      cursorY -= gapBelow;
    }

    function drawParagraph(
      text: string,
      options: {
        font?: PDFFont;
        fontSize?: number;
        color?: Color;
        indent?: number;
        gapAfter?: number;
      } = {},
    ) {
      const font = options.font ?? regular;
      const fontSize = options.fontSize ?? 9;
      const color = options.color ?? INK;
      const indent = options.indent ?? 0;
      const leading = fontSize * 1.32;
      const lines = wrapText(font, text, fontSize, contentWidth - indent);
      for (const line of lines) {
        ensureSpace(leading);
        currentPage.drawText(line, {
          x: MARGIN_X + indent,
          y: cursorY - fontSize,
          size: fontSize,
          font,
          color,
        });
        cursorY -= leading;
      }
      cursorY -= options.gapAfter ?? 3.5;
    }

    function drawInlineRuns(runs: readonly PrimerInline[], indent = 0, prefix = "") {
      const fontSize = 9;
      const leading = fontSize * 1.32;
      const prefixWidth = prefix !== "" ? regular.widthOfTextAtSize(prefix, fontSize) : 0;

      type Token = Readonly<{ text: string; font: PDFFont; color: Color }>;
      const tokens: Token[] = [];
      for (const run of runs) {
        const font = run.kind === "bold" ? bold : regular;
        const color = run.kind === "card" ? CARD_ACCENT : INK;
        const raw = run.kind === "card" ? run.name : run.text;
        for (const piece of safeText(font, raw).split(/(\s+)/)) {
          if (piece !== "") tokens.push({ text: piece, font, color });
        }
      }

      const maxLineWidth = contentWidth - indent - prefixWidth;
      const lines: Token[][] = [];
      let currentLine: Token[] = [];
      let currentWidth = 0;

      for (const token of tokens) {
        if (currentLine.length === 0 && /^\s+$/.test(token.text)) continue;
        const tokenWidth = token.font.widthOfTextAtSize(token.text, fontSize);
        if (currentWidth + tokenWidth > maxLineWidth && currentLine.length > 0) {
          lines.push(currentLine);
          currentLine = /^\s+$/.test(token.text) ? [] : [token];
          currentWidth = currentLine.length === 0 ? 0 : tokenWidth;
        } else {
          currentLine.push(token);
          currentWidth += tokenWidth;
        }
      }
      if (currentLine.length > 0) lines.push(currentLine);

      for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
        ensureSpace(leading);
        let x = MARGIN_X + indent;
        if (prefix !== "" && lineIndex === 0) {
          currentPage.drawText(prefix, {
            x,
            y: cursorY - fontSize,
            size: fontSize,
            font: regular,
            color: MUTED,
          });
        }
        x += prefixWidth;
        for (const token of lines[lineIndex] ?? []) {
          currentPage.drawText(token.text, {
            x,
            y: cursorY - fontSize,
            size: fontSize,
            font: token.font,
            color: token.color,
          });
          x += token.font.widthOfTextAtSize(token.text, fontSize);
        }
        cursorY -= leading;
      }
      cursorY -= prefix !== "" ? 1.5 : 3.5;
    }

    function drawSectionHeading(title: string, level: 1 | 2, bookmarkTitle?: string) {
      const fontSize = level === 1 ? 12.5 : 10;
      const spaceBefore = level === 1 ? 8 : 5;
      ensureSpace(spaceBefore + fontSize + 26);
      cursorY -= spaceBefore;
      const bookmarkY = Math.min(size.height - 20, cursorY + 6);
      bookmarks.push({
        title: bookmarkTitle ?? title,
        level,
        pageRef: currentPage.ref,
        topY: bookmarkY,
      });
      currentPage.drawText(safeText(bold, title), {
        x: MARGIN_X,
        y: cursorY - fontSize,
        size: fontSize,
        font: bold,
        color: INK,
      });
      cursorY -= fontSize + (level === 1 ? 3 : 2.5);
      if (level === 1) drawHorizontalRule(0, 5);
    }

    /** Renders the Deck List in two compact columns with right-aligned graphical mana pips. */
    function drawDeckList(
      commanders: readonly GuideCardEntry[],
      groups: readonly Readonly<{
        title: string;
        cardCount: number;
        lines: readonly GuideCardEntry[];
      }>[],
    ) {
      const allGroups: readonly Readonly<{
        title: string;
        bookmark: boolean;
        lines: readonly GuideCardEntry[];
      }>[] = [
        ...(commanders.length > 0
          ? [{ title: `Commander (${commanders.length})`, bookmark: false, lines: commanders }]
          : []),
        ...groups.map((group) => ({
          title: `${group.title} (${group.cardCount})`,
          bookmark: true,
          lines: group.lines,
        })),
      ];

      let column: 0 | 1 = 0;
      let columnTopY = cursorY;
      let colY = cursorY;
      let lowestY = cursorY;

      function columnX(): number {
        return MARGIN_X + (column === 0 ? 0 : columnWidth + COLUMN_GAP);
      }

      function ensureColumnSpace(height: number) {
        if (colY - height >= MARGIN_BOTTOM) return;
        lowestY = Math.min(lowestY, colY);
        if (column === 0) {
          column = 1;
          colY = columnTopY;
        } else {
          currentPage = addPage();
          column = 0;
          columnTopY = size.height - MARGIN_TOP;
          colY = columnTopY;
          lowestY = columnTopY;
        }
      }

      for (const group of allGroups) {
        ensureColumnSpace(28);
        const x = columnX();
        if (group.bookmark) {
          bookmarks.push({
            title: group.title,
            level: 2,
            pageRef: currentPage.ref,
            topY: Math.min(size.height - 20, colY + 4),
          });
        }
        currentPage.drawText(clipText(bold, group.title, 9.5, columnWidth), {
          x,
          y: colY - 9.5,
          size: 9.5,
          font: bold,
          color: INK,
        });
        colY -= 11.5;
        currentPage.drawLine({
          start: { x, y: colY },
          end: { x: x + columnWidth, y: colY },
          thickness: 0.4,
          color: RULE_COLOR,
        });
        colY -= 3;

        for (const entry of group.lines) {
          const oracleSummary =
            entry.oracleText !== null
              ? `${entry.typeLine}${entry.printedStats !== null ? ` (${entry.printedStats})` : ""} -- ${entry.oracleText.replace(/\s*\n\s*/g, " / ")}`
              : null;
          const oracleLines =
            oracleSummary !== null ? wrapText(regular, oracleSummary, 7, columnWidth - 18) : [];
          const noteLines =
            entry.note !== null ? wrapText(italic, entry.note, 7.5, columnWidth - 18) : [];
          const entryHeight = 11 + oracleLines.length * 8.5 + noteLines.length * 9 + 1;
          ensureColumnSpace(entryHeight);

          const rowX = columnX();
          const baselineY = colY - 8.5;
          currentPage.drawText(`${entry.quantity}x`, {
            x: rowX,
            y: baselineY,
            size: 8.5,
            font: regular,
            color: MUTED,
          });

          const landCostString =
            entry.manaCost === "" && entry.producedMana.length > 0
              ? entry.producedMana.map((color) => `{${color}}`).join("")
              : "";
          const pipsCost = entry.manaCost !== "" ? entry.manaCost : landCostString;
          const pipWidth = pipsCost !== "" ? manaPips.measureCost(pipsCost, PIP_DIAMETER, 1.2) : 0;
          const arrowWidth = landCostString !== "" ? regular.widthOfTextAtSize("-> ", 7) : 0;
          const rightClusterWidth = pipWidth + arrowWidth;
          const nameWidth = columnWidth - 18 - (rightClusterWidth > 0 ? rightClusterWidth + 5 : 0);
          currentPage.drawText(clipText(bold, entry.name, 8.5, nameWidth), {
            x: rowX + 17,
            y: baselineY,
            size: 8.5,
            font: bold,
            color: INK,
          });

          if (pipWidth > 0) {
            const pipsLeftX = rowX + columnWidth - pipWidth;
            if (landCostString !== "") {
              currentPage.drawText("-> ", {
                x: pipsLeftX - arrowWidth,
                y: baselineY + 0.5,
                size: 7,
                font: regular,
                color: MUTED,
              });
            }
            manaPips.drawCost(currentPage, pipsCost, pipsLeftX, baselineY + 2.8, PIP_DIAMETER, 1.2);
          }

          colY -= 11;
          for (const oracleLine of oracleLines) {
            currentPage.drawText(oracleLine, {
              x: rowX + 17,
              y: colY - 7,
              size: 7,
              font: regular,
              color: MUTED,
            });
            colY -= 8.5;
          }
          for (const noteLine of noteLines) {
            currentPage.drawText(noteLine, {
              x: rowX + 17,
              y: colY - 7.5,
              size: 7.5,
              font: italic,
              color: MUTED,
            });
            colY -= 9;
          }
          colY -= 1;
        }
        colY -= 5;
      }

      cursorY = Math.min(lowestY, colY) - 4;
    }

    // --- Title Header ---
    drawParagraph(guide.deckName, { font: bold, fontSize: 17, color: INK, gapAfter: 2 });

    const metaParts: string[] = [
      guide.formatLabel,
      `${guide.cardCount} cards${guide.sideboardCount > 0 ? ` (+${guide.sideboardCount} sideboard)` : ""}`,
    ];
    if (guide.commanderNames.length > 0) {
      metaParts.push(`Commander: ${guide.commanderNames.join(" & ")}`);
    }
    if (guide.targetBracket !== null) {
      metaParts.push(
        `Target Bracket ${guide.targetBracket} (${BRACKET_NAMES[guide.targetBracket]})`,
      );
    }
    if (guide.estimatedBracket !== null) {
      metaParts.push(
        `Est. Bracket ${guide.estimatedBracket} (${BRACKET_NAMES[guide.estimatedBracket]})`,
      );
    }
    metaParts.push(`By ${guide.ownerName}`, guide.generatedAtIso);
    drawParagraph(metaParts.join("  |  "), {
      font: regular,
      fontSize: 8.5,
      color: MUTED,
      gapAfter: 3,
    });

    if (guide.colorIdentity.length > 0) {
      ensureSpace(12);
      const label = "Colors: ";
      currentPage.drawText(label, {
        x: MARGIN_X,
        y: cursorY - 8.5,
        size: 8.5,
        font: regular,
        color: MUTED,
      });
      const labelWidth = regular.widthOfTextAtSize(label, 8.5);
      manaPips.drawCost(
        currentPage,
        guide.colorIdentity.map((color) => `{${color}}`).join(""),
        MARGIN_X + labelWidth + 2,
        cursorY - 5.8,
        PIP_DIAMETER,
      );
      cursorY -= 12;
    }
    drawHorizontalRule(2, 7);

    // --- Compact 2-Column Table of Contents ---
    if (guide.includeToc && guide.toc.length > 0) {
      drawParagraph("Contents", { font: bold, fontSize: 10, color: INK, gapAfter: 2 });
      const rows = Math.ceil(guide.toc.length / 2);
      const rowHeight = 10.5;
      for (let row = 0; row < rows; row += 1) {
        ensureSpace(rowHeight);
        for (const col of [0, 1] as const) {
          const entry = guide.toc[col === 0 ? row : row + rows];
          if (entry === undefined) continue;
          const font = entry.level === 1 ? bold : regular;
          const indent = entry.level === 2 ? 10 : 0;
          const label = entry.level === 2 ? `- ${entry.title}` : entry.title;
          currentPage.drawText(clipText(font, label, 8.2, columnWidth - indent), {
            x: MARGIN_X + (col === 0 ? 0 : columnWidth + COLUMN_GAP) + indent,
            y: cursorY - 8.2,
            size: 8.2,
            font,
            color: entry.level === 1 ? INK : MUTED,
          });
        }
        cursorY -= rowHeight;
      }
      drawHorizontalRule(3, 7);
    }

    const canvas: PdfGuideCanvas = {
      regular,
      bold,
      ink: INK,
      marginX: MARGIN_X,
      pipDiameter: PIP_DIAMETER,
      manaPips,
      currentPage: () => currentPage,
      cursorY: () => cursorY,
      advanceY: (delta) => {
        cursorY -= delta;
      },
      ensureSpace,
      drawParagraph,
      drawInlineRuns,
      drawSectionHeading,
      drawDeckList,
    };

    for (const section of guide.sections) {
      drawPdfGuideSection(canvas, section);
    }

    // --- Running headers & footers ---
    const totalPages = pages.length;
    const headerTitle = safeText(regular, guide.deckName);
    for (let index = 0; index < totalPages; index += 1) {
      const page = pages[index];
      if (page === undefined) continue;
      if (index > 0) {
        page.drawText(headerTitle, {
          x: MARGIN_X,
          y: size.height - 26,
          size: 7.5,
          font: regular,
          color: MUTED,
        });
      }
      const footerLeft = `Proxy Library  |  ${guide.generatedAtIso}`;
      const footerRight = `Page ${index + 1} of ${totalPages}`;
      page.drawText(footerLeft, { x: MARGIN_X, y: 22, size: 7.5, font: regular, color: MUTED });
      page.drawText(footerRight, {
        x: MARGIN_X + contentWidth - regular.widthOfTextAtSize(footerRight, 7.5),
        y: 22,
        size: 7.5,
        font: regular,
        color: MUTED,
      });
    }

    attachPdfOutlines(pdfDocument, bookmarks);
    return pdfDocument.save();
  }

  return { render };
}
