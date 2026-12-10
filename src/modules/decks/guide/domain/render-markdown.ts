import { BRACKET_NAMES, type PrimerBlock, type PrimerInline } from "@/modules/decks/core/client";
import { assertNever } from "@/shared/kernel";
import { COLORS, curveSlotLabel, TAGS } from "@/shared/mtg";
import {
  formatEstimatedBracket,
  GUIDE_ROLE_LABELS,
  type GuideCardEntry,
  type GuideDocument,
  type GuideSection,
} from "./build-guide";

// Emits a portable Markdown Deck Guide from a canonical GuideDocument (design doc 79). Pure.

function renderInlineMarkdown(runs: readonly PrimerInline[]): string {
  return runs
    .map((run) => {
      switch (run.kind) {
        case "text":
          return run.text;
        case "bold":
          return `**${run.text}**`;
        case "italic":
          return `*${run.text}*`;
        case "code":
          return run.text.includes("`") ? `\`\` ${run.text} \`\`` : `\`${run.text}\``;
        case "strike":
          return `~~${run.text}~~`;
        case "link":
          return `[${run.label}](${run.href})`;
        case "card":
          return `[[${run.name}]]`;
        default:
          return assertNever(run);
      }
    })
    .join("");
}

function renderPrimerBlocks(blocks: readonly PrimerBlock[]): string[] {
  const output: string[] = [];
  for (const block of blocks) {
    switch (block.kind) {
      case "heading": {
        const prefix = block.level <= 2 ? "###" : "####";
        output.push(`${prefix} ${renderInlineMarkdown(block.content)}`, "");
        break;
      }
      case "paragraph":
        output.push(renderInlineMarkdown(block.content), "");
        break;
      case "list":
        for (let index = 0; index < block.items.length; index += 1) {
          const item = block.items[index];
          if (item === undefined) continue;
          const marker = block.ordered ? `${index + 1}.` : "-";
          output.push(`${marker} ${renderInlineMarkdown(item)}`);
        }
        output.push("");
        break;
      case "codeBlock":
        output.push(`\`\`\`${block.language ?? ""}`, block.code, "```", "");
        break;
      case "blockquote":
        output.push(`> ${renderInlineMarkdown(block.content)}`, "");
        break;
      case "rule":
        output.push("---", "");
        break;
      default:
        assertNever(block);
    }
  }
  return output;
}

function formatCardLines(entry: GuideCardEntry): string[] {
  const cost =
    entry.manaCost !== ""
      ? ` \`${entry.manaCost}\``
      : entry.producedMana.length > 0
        ? ` → \`${entry.producedMana.map((color) => `{${color}}`).join("")}\``
        : "";
  const note = entry.note !== null ? ` — *${entry.note}*` : "";
  const lines = [`- ${entry.quantity}x **${entry.name}**${cost}${note}`];
  if (entry.oracleText !== null) {
    const stats = entry.printedStats !== null ? ` (${entry.printedStats})` : "";
    const flatOracle = entry.oracleText.replace(/\s*\n\s*/g, " / ");
    lines.push(`  - *${entry.typeLine}${stats}* — ${flatOracle}`);
  }
  return lines;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function renderSection(section: GuideSection): string[] {
  const lines: string[] = [`## ${section.title}`, ""];

  switch (section.kind) {
    case "plan": {
      if (section.plan !== null) lines.push(section.plan, "");
      if (section.winCons.length > 0) {
        lines.push("### Win Conditions", "");
        for (const winCon of section.winCons) lines.push(`- ${winCon}`);
        lines.push("");
      }
      if (section.keyCards.length > 0) {
        lines.push("### Key Cards", "");
        for (const item of section.keyCards) {
          lines.push(
            item.reason === ""
              ? `- **${item.cardName}**`
              : `- **${item.cardName}** — ${item.reason}`,
          );
        }
        lines.push("");
      }
      if (section.mulligan !== null) {
        lines.push("### Mulligan Guide", "", section.mulligan, "");
      }
      if (section.pilotNotes !== null) {
        lines.push("### Pilot Notes", "", section.pilotNotes, "");
      }
      return lines;
    }
    case "primer":
      return [...lines, ...renderPrimerBlocks(section.blocks)];
    case "combos": {
      if (section.declared.length > 0) {
        lines.push("### Declared Combos", "");
        for (const combo of section.declared) lines.push(`- ${combo}`);
        lines.push("");
      }
      if (section.detected.length > 0) {
        lines.push("### Detected Two-Card Combos", "");
        for (const combo of section.detected) {
          const result = combo.produces.length > 0 ? ` — ${combo.produces.join(", ")}` : "";
          lines.push(`- **${combo.cards.join(" + ")}**${result}`);
        }
        lines.push("");
      }
      return lines;
    }
    case "deckList": {
      if (section.commanders.length > 0) {
        lines.push(`### Commander (${section.commanders.length})`, "");
        for (const commander of section.commanders) lines.push(...formatCardLines(commander));
        lines.push("");
      }
      for (const group of section.groups) {
        lines.push(`### ${group.title} (${group.cardCount})`, "");
        for (const entry of group.lines) lines.push(...formatCardLines(entry));
        lines.push("");
      }
      return lines;
    }
    case "stats": {
      const { stats, odds } = section;
      lines.push(
        `- **Cards:** ${stats.cardCount}${stats.sideboardCount > 0 ? ` (+${stats.sideboardCount} sideboard)` : ""}`,
        `- **Lands:** ${stats.lands} · **Non-land mana sources:** ${stats.otherManaSources}`,
        `- **Average mana value:** ${stats.averageManaValue.toFixed(2)}`,
        "",
      );

      // Mana curve table
      lines.push("### Mana Curve", "", "| MV | Spells | Creatures |", "| --- | ---: | ---: |");
      for (let slot = 0; slot < stats.curve.length; slot += 1) {
        lines.push(
          `| ${curveSlotLabel(slot)} | ${stats.curve[slot] ?? 0} | ${stats.creatureCurve[slot] ?? 0} |`,
        );
      }
      lines.push("");

      // Color pips vs sources
      const activeColors = COLORS.filter(
        (color) => stats.pips[color] > 0 || stats.sources[color] > 0,
      );
      if (activeColors.length > 0) {
        lines.push(
          "### Color Balance",
          "",
          "| Color | Mana Pips | Sources |",
          "| --- | ---: | ---: |",
        );
        for (const color of activeColors) {
          lines.push(`| {${color}} | ${stats.pips[color]} | ${stats.sources[color]} |`);
        }
        lines.push("");
      }

      // Role counts
      const roles = TAGS.filter((tag) => stats.tags[tag] > 0);
      if (roles.length > 0) {
        lines.push("### Role Breakdown", "");
        for (const tag of roles) {
          lines.push(`- **${GUIDE_ROLE_LABELS[tag]}:** ${stats.tags[tag]}`);
        }
        lines.push("");
      }

      // Opening hand odds
      if (odds !== null) {
        lines.push(
          "### Opening Hand Odds",
          "",
          `- **2–5 lands (playable opener):** ${percent(odds.opening.playableLands)} (${percent(odds.opening.playableAfterFirstMulligan)} after 1st mulligan)`,
          `- **At least 1 early ramp spell:** ${percent(odds.opening.atLeastOneEarlyRamp)}`,
          `- **2+ lands and early ramp by turn 3:** ${percent(odds.rampByTurn3.twoLandsAndEarlyRamp)}`,
          "",
        );
      }
      return lines;
    }
    case "tokens": {
      for (const token of section.tokens) {
        const makers = token.madeBy.length > 0 ? ` — made by ${token.madeBy.join(", ")}` : "";
        lines.push(`- **${token.name}**${makers}`);
      }
      lines.push("");
      return lines;
    }
    case "avoid": {
      for (const item of section.items) {
        lines.push(
          item.reason === "" ? `- **${item.cardName}**` : `- **${item.cardName}** — ${item.reason}`,
        );
      }
      lines.push("");
      return lines;
    }
    default:
      return assertNever(section);
  }
}

/** Renders a canonical GuideDocument as clean, portable Markdown. */
export function renderGuideMarkdown(document: GuideDocument): string {
  const lines: string[] = [`# ${document.deckName}`, ""];

  const metadata: string[] = [
    `**Format:** ${document.formatLabel}`,
    `**Cards:** ${document.cardCount}${document.sideboardCount > 0 ? ` (+${document.sideboardCount} sideboard)` : ""}`,
  ];
  if (document.commanderNames.length > 0) {
    metadata.push(`**Commander:** ${document.commanderNames.join(" & ")}`);
  }
  if (document.colorIdentity.length > 0) {
    metadata.push(`**Colors:** ${document.colorIdentity.map((color) => `{${color}}`).join("")}`);
  }
  if (document.targetBracket !== null) {
    metadata.push(
      `**Target Bracket:** ${document.targetBracket} (${BRACKET_NAMES[document.targetBracket]})`,
    );
  }
  if (document.estimatedBracket !== null) {
    metadata.push(`**Estimated Bracket:** ${formatEstimatedBracket(document.estimatedBracket)}`);
  }
  metadata.push(`**By:** ${document.ownerName}`, `**Generated:** ${document.generatedAtIso}`);
  lines.push(metadata.join(" · "), "");

  if (document.includeToc && document.toc.length > 0) {
    lines.push("## Contents", "");
    for (const entry of document.toc) {
      const indent = entry.level === 2 ? "  " : "";
      lines.push(`${indent}- [${entry.title}](#${entry.id})`);
    }
    lines.push("");
  }

  for (const section of document.sections) {
    lines.push(...renderSection(section));
  }

  return `${lines.join("\n").trimEnd()}\n`;
}
