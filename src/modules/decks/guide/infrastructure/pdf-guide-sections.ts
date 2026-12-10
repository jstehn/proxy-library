import type { Color, PDFFont, PDFPage } from "pdf-lib";
import { plainInlineText, type PrimerInline } from "@/modules/decks/core/client";
import { assertNever } from "@/shared/kernel";
import { COLORS, curveSlotLabel, TAGS } from "@/shared/mtg";
import { GUIDE_ROLE_LABELS, type GuideCardEntry, type GuideSection } from "../domain/build-guide";
import type { ManaPipPainter } from "./pdf-mana-pips";

// Draws individual GuideSection variants onto a PdfGuideCanvas (design doc 79).

export type PdfGuideCanvas = Readonly<{
  regular: PDFFont;
  bold: PDFFont;
  ink: Color;
  marginX: number;
  pipDiameter: number;
  manaPips: ManaPipPainter;
  currentPage(): PDFPage;
  cursorY(): number;
  advanceY(delta: number): void;
  ensureSpace(requiredHeight: number): void;
  drawParagraph(
    text: string,
    options?: {
      font?: PDFFont;
      fontSize?: number;
      color?: Color;
      indent?: number;
      gapAfter?: number;
    },
  ): void;
  drawInlineRuns(runs: readonly PrimerInline[], indent?: number, prefix?: string): void;
  drawSectionHeading(title: string, level: 1 | 2, bookmarkTitle?: string): void;
  drawDeckList(
    commanders: readonly GuideCardEntry[],
    groups: readonly Readonly<{
      title: string;
      cardCount: number;
      lines: readonly GuideCardEntry[];
    }>[],
  ): void;
}>;

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/** Draws one GuideSection onto the active PDF canvas. */
export function drawPdfGuideSection(canvas: PdfGuideCanvas, section: GuideSection): void {
  canvas.drawSectionHeading(section.title, 1);

  switch (section.kind) {
    case "plan": {
      if (section.plan !== null) canvas.drawParagraph(section.plan);
      if (section.winCons.length > 0) {
        canvas.drawParagraph("Win Conditions", { font: canvas.bold, fontSize: 10.5, gapAfter: 2 });
        for (const winCon of section.winCons) {
          canvas.drawParagraph(`- ${winCon}`, { indent: 8, gapAfter: 2 });
        }
        canvas.advanceY(3);
      }
      if (section.keyCards.length > 0) {
        canvas.drawParagraph("Key Cards", { font: canvas.bold, fontSize: 10.5, gapAfter: 2 });
        for (const item of section.keyCards) {
          const line = item.reason === "" ? item.cardName : `${item.cardName} -- ${item.reason}`;
          canvas.drawParagraph(`- ${line}`, { indent: 8, gapAfter: 2 });
        }
        canvas.advanceY(3);
      }
      if (section.mulligan !== null) {
        canvas.drawParagraph("Mulligan Guide", { font: canvas.bold, fontSize: 10.5, gapAfter: 2 });
        canvas.drawParagraph(section.mulligan);
      }
      if (section.pilotNotes !== null) {
        canvas.drawParagraph("Pilot Notes", { font: canvas.bold, fontSize: 10.5, gapAfter: 2 });
        canvas.drawParagraph(section.pilotNotes);
      }
      return;
    }
    case "primer": {
      for (const block of section.blocks) {
        switch (block.kind) {
          case "heading": {
            const headingText = plainInlineText(block.content).trim();
            if (block.level <= 2) {
              canvas.drawSectionHeading(headingText, 2);
            } else {
              canvas.drawParagraph(headingText, { font: canvas.bold, fontSize: 9.5, gapAfter: 2 });
            }
            break;
          }
          case "paragraph":
            canvas.drawInlineRuns(block.content);
            break;
          case "list":
            for (let index = 0; index < block.items.length; index += 1) {
              const item = block.items[index];
              if (item === undefined) continue;
              const marker = block.ordered ? `${index + 1}. ` : "- ";
              canvas.drawInlineRuns(item, 8, marker);
            }
            canvas.advanceY(2);
            break;
          case "codeBlock":
            for (const line of block.code.split(/\r?\n/)) {
              canvas.drawParagraph(line === "" ? " " : line, {
                indent: 10,
                fontSize: 8.5,
                gapAfter: 1,
              });
            }
            canvas.advanceY(3);
            break;
          case "blockquote":
            canvas.drawInlineRuns(block.content, 10, "| ");
            break;
          case "rule":
            canvas.drawParagraph("---", { gapAfter: 3 });
            break;
          default:
            assertNever(block);
        }
      }
      return;
    }
    case "combos": {
      if (section.declared.length > 0) {
        canvas.drawParagraph("Declared Combos", { font: canvas.bold, fontSize: 10.5, gapAfter: 2 });
        for (const combo of section.declared) {
          canvas.drawParagraph(`- ${combo}`, { indent: 8, gapAfter: 2 });
        }
        canvas.advanceY(3);
      }
      if (section.detected.length > 0) {
        canvas.drawParagraph("Detected Two-Card Combos", {
          font: canvas.bold,
          fontSize: 10.5,
          gapAfter: 2,
        });
        for (const combo of section.detected) {
          const produces = combo.produces.length > 0 ? ` -- ${combo.produces.join(", ")}` : "";
          canvas.drawParagraph(`- ${combo.cards.join(" + ")}${produces}`, {
            indent: 8,
            gapAfter: 2,
          });
        }
      }
      return;
    }
    case "deckList": {
      canvas.drawDeckList(section.commanders, section.groups);
      return;
    }
    case "stats": {
      const { stats, odds } = section;
      canvas.drawParagraph(
        `Cards: ${stats.cardCount}${stats.sideboardCount > 0 ? ` (+${stats.sideboardCount} sideboard)` : ""}  |  Lands: ${stats.lands}  |  Non-land mana: ${stats.otherManaSources}  |  Avg MV: ${stats.averageManaValue.toFixed(2)}`,
        { font: canvas.bold, fontSize: 9.5, gapAfter: 6 },
      );

      const curveSummary = stats.curve
        .map((count, slot) => `${curveSlotLabel(slot)}: ${count}`)
        .join("   ");
      canvas.drawParagraph(`Mana curve (spells): ${curveSummary}`, { fontSize: 9.5, gapAfter: 5 });

      const activeColors = COLORS.filter(
        (color) => stats.pips[color] > 0 || stats.sources[color] > 0,
      );
      if (activeColors.length > 0) {
        canvas.ensureSpace(16);
        canvas.drawParagraph("Color balance (pips / sources):", {
          font: canvas.bold,
          fontSize: 9.5,
          gapAfter: 3,
        });
        canvas.ensureSpace(16);
        let pipX = canvas.marginX + 6;
        const rowY = canvas.cursorY() - 9;
        const page = canvas.currentPage();
        for (const color of activeColors) {
          canvas.manaPips.drawSymbol(
            page,
            color,
            pipX + canvas.pipDiameter / 2,
            rowY + 3,
            canvas.pipDiameter,
          );
          const text = ` ${stats.pips[color]} / ${stats.sources[color]}   `;
          page.drawText(text, {
            x: pipX + canvas.pipDiameter + 2,
            y: rowY,
            size: 9,
            font: canvas.regular,
            color: canvas.ink,
          });
          pipX += canvas.pipDiameter + 2 + canvas.regular.widthOfTextAtSize(text, 9) + 6;
        }
        canvas.advanceY(16);
      }

      const roles = TAGS.filter((tag) => stats.tags[tag] > 0);
      if (roles.length > 0) {
        canvas.drawParagraph(
          `Roles: ${roles.map((tag) => `${GUIDE_ROLE_LABELS[tag]} ${stats.tags[tag]}`).join("  |  ")}`,
          { fontSize: 9.5, gapAfter: 5 },
        );
      }

      if (odds !== null) {
        canvas.drawParagraph("Opening Hand Odds", { font: canvas.bold, fontSize: 10, gapAfter: 2 });
        canvas.drawParagraph(
          `- 2-5 lands (playable opener): ${formatPercent(odds.opening.playableLands)} (${formatPercent(odds.opening.playableAfterFirstMulligan)} after 1st mulligan)`,
          { indent: 8, fontSize: 9.5, gapAfter: 2 },
        );
        canvas.drawParagraph(
          `- At least 1 early ramp spell: ${formatPercent(odds.opening.atLeastOneEarlyRamp)}`,
          { indent: 8, fontSize: 9.5, gapAfter: 2 },
        );
        canvas.drawParagraph(
          `- 2+ lands and early ramp by turn 3: ${formatPercent(odds.rampByTurn3.twoLandsAndEarlyRamp)}`,
          { indent: 8, fontSize: 9.5, gapAfter: 4 },
        );
      }
      return;
    }
    case "tokens": {
      for (const token of section.tokens) {
        const makers = token.madeBy.length > 0 ? ` -- made by ${token.madeBy.join(", ")}` : "";
        canvas.drawParagraph(`- ${token.name}${makers}`, { indent: 8, fontSize: 9.5, gapAfter: 2 });
      }
      return;
    }
    case "avoid": {
      for (const item of section.items) {
        const text = item.reason === "" ? item.cardName : `${item.cardName} -- ${item.reason}`;
        canvas.drawParagraph(`- ${text}`, { indent: 8, fontSize: 9.5, gapAfter: 2 });
      }
      return;
    }
    default:
      assertNever(section);
  }
}
