import { BRACKET_NAMES, type PrimerBlock, type PrimerInline } from "@/modules/decks/core/client";
import { assertNever } from "@/shared/kernel";
import { COLORS, curveSlotLabel, TAGS } from "@/shared/mtg";
import {
  GUIDE_ROLE_LABELS,
  type GuideCardEntry,
  type GuideDocument,
  type GuideSection,
} from "./build-guide";

// Emits a self-contained, print-ready HTML5 Deck Guide (design doc 79). Pure & XSS-safe.

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderInlineHtml(
  runs: readonly PrimerInline[],
  cardAnchors: ReadonlyMap<string, string>,
): string {
  return runs
    .map((run) => {
      switch (run.kind) {
        case "text":
          return escapeHtml(run.text);
        case "bold":
          return `<strong>${escapeHtml(run.text)}</strong>`;
        case "card": {
          const anchor = cardAnchors.get(run.name.toLowerCase());
          const escaped = escapeHtml(run.name);
          return anchor !== undefined
            ? `<a class="card-ref" href="#${escapeHtml(anchor)}">${escaped}</a>`
            : `<span class="card-ref">${escaped}</span>`;
        }
        default:
          return assertNever(run);
      }
    })
    .join("");
}

function renderPrimerHtml(
  blocks: readonly PrimerBlock[],
  headingIds: readonly string[],
  cardAnchors: ReadonlyMap<string, string>,
): string {
  let headingIndex = 0;
  return blocks
    .map((block) => {
      switch (block.kind) {
        case "heading": {
          const tag = block.level <= 2 ? "h3" : "h4";
          const id = headingIds[headingIndex];
          headingIndex += 1;
          const idAttr = id !== undefined ? ` id="${escapeHtml(id)}"` : "";
          return `<${tag}${idAttr}>${renderInlineHtml(block.content, cardAnchors)}</${tag}>`;
        }
        case "paragraph":
          return `<p>${renderInlineHtml(block.content, cardAnchors)}</p>`;
        case "list": {
          const tag = block.ordered ? "ol" : "ul";
          return `<${tag}>${block.items.map((item) => `<li>${renderInlineHtml(item, cardAnchors)}</li>`).join("")}</${tag}>`;
        }
        default:
          return assertNever(block);
      }
    })
    .join("\n");
}

function renderCardEntry(entry: GuideCardEntry): string {
  const cost =
    entry.manaCost !== ""
      ? `<span class="mana">${escapeHtml(entry.manaCost)}</span>`
      : entry.producedMana.length > 0
        ? `<span class="mana land-mana" title="Produces mana">→ ${escapeHtml(entry.producedMana.map((color) => `{${color}}`).join(""))}</span>`
        : "";
  const oracle =
    entry.oracleText !== null
      ? `<div class="card-oracle"><span class="card-type">${escapeHtml(entry.typeLine)}${entry.printedStats !== null ? ` (${escapeHtml(entry.printedStats)})` : ""}</span> — ${escapeHtml(entry.oracleText.replace(/\s*\n\s*/g, " · "))}</div>`
      : "";
  const note = entry.note !== null ? `<div class="card-note">${escapeHtml(entry.note)}</div>` : "";
  return `<li id="${escapeHtml(entry.anchorId)}" class="card-row"><div class="card-main"><span class="qty">${entry.quantity}x</span> <span class="card-name">${escapeHtml(entry.name)}</span>${cost}</div>${oracle}${note}</li>`;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function renderSectionHtml(
  section: GuideSection,
  cardAnchors: ReadonlyMap<string, string>,
): string {
  const heading = `<h2 id="${escapeHtml(section.id)}">${escapeHtml(section.title)}</h2>`;

  switch (section.kind) {
    case "plan": {
      const parts: string[] = [heading];
      if (section.plan !== null) parts.push(`<p>${escapeHtml(section.plan)}</p>`);
      if (section.winCons.length > 0) {
        parts.push(
          `<h3>Win Conditions</h3><ul>${section.winCons.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`,
        );
      }
      if (section.keyCards.length > 0) {
        parts.push(
          `<h3>Key Cards</h3><ul>${section.keyCards
            .map((item) => {
              const anchor = cardAnchors.get(item.cardName.toLowerCase());
              const name =
                anchor !== undefined
                  ? `<a class="card-ref" href="#${escapeHtml(anchor)}"><strong>${escapeHtml(item.cardName)}</strong></a>`
                  : `<strong>${escapeHtml(item.cardName)}</strong>`;
              return item.reason === ""
                ? `<li>${name}</li>`
                : `<li>${name} — ${escapeHtml(item.reason)}</li>`;
            })
            .join("")}</ul>`,
        );
      }
      if (section.mulligan !== null) {
        parts.push(`<h3>Mulligan Guide</h3><p>${escapeHtml(section.mulligan)}</p>`);
      }
      if (section.pilotNotes !== null) {
        parts.push(`<h3>Pilot Notes</h3><p>${escapeHtml(section.pilotNotes)}</p>`);
      }
      return `<section>${parts.join("\n")}</section>`;
    }
    case "primer":
      return `<section>${heading}\n${renderPrimerHtml(section.blocks, section.headingIds, cardAnchors)}</section>`;
    case "combos": {
      const parts: string[] = [heading];
      if (section.declared.length > 0) {
        parts.push(
          `<h3>Declared Combos</h3><ul>${section.declared.map((combo) => `<li>${escapeHtml(combo)}</li>`).join("")}</ul>`,
        );
      }
      if (section.detected.length > 0) {
        parts.push(
          `<h3>Detected Two-Card Combos</h3><ul>${section.detected
            .map((combo) => {
              const produces =
                combo.produces.length > 0 ? ` — ${escapeHtml(combo.produces.join(", "))}` : "";
              return `<li><strong>${escapeHtml(combo.cards.join(" + "))}</strong>${produces}</li>`;
            })
            .join("")}</ul>`,
        );
      }
      return `<section>${parts.join("\n")}</section>`;
    }
    case "deckList": {
      const groupHtml: string[] = [];
      if (section.commanders.length > 0) {
        groupHtml.push(
          `<div class="deck-group"><h3>Commander (${section.commanders.length})</h3><ul class="card-list">${section.commanders.map(renderCardEntry).join("")}</ul></div>`,
        );
      }
      for (const group of section.groups) {
        groupHtml.push(
          `<div class="deck-group"><h3 id="${escapeHtml(group.id)}">${escapeHtml(group.title)} (${group.cardCount})</h3><ul class="card-list">${group.lines.map(renderCardEntry).join("")}</ul></div>`,
        );
      }
      return `<section>${heading}\n<div class="deck-groups">${groupHtml.join("\n")}</div></section>`;
    }
    case "stats": {
      const { stats, odds } = section;
      const parts: string[] = [
        heading,
        `<p class="stat-summary"><strong>Cards:</strong> ${stats.cardCount}${stats.sideboardCount > 0 ? ` (+${stats.sideboardCount} sideboard)` : ""} · <strong>Lands:</strong> ${stats.lands} · <strong>Non-land mana:</strong> ${stats.otherManaSources} · <strong>Avg MV:</strong> ${stats.averageManaValue.toFixed(2)}</p>`,
      ];
      const curveRows = stats.curve
        .map(
          (count, slot) =>
            `<tr><td>${escapeHtml(curveSlotLabel(slot))}</td><td class="num">${count}</td><td class="num">${stats.creatureCurve[slot] ?? 0}</td></tr>`,
        )
        .join("");
      parts.push(
        `<div class="stat-grid"><div><h3>Mana Curve</h3><table><thead><tr><th>MV</th><th class="num">Spells</th><th class="num">Creatures</th></tr></thead><tbody>${curveRows}</tbody></table></div>`,
      );
      const activeColors = COLORS.filter(
        (color) => stats.pips[color] > 0 || stats.sources[color] > 0,
      );
      if (activeColors.length > 0) {
        const colorRows = activeColors
          .map(
            (color) =>
              `<tr><td>{${color}}</td><td class="num">${stats.pips[color]}</td><td class="num">${stats.sources[color]}</td></tr>`,
          )
          .join("");
        parts.push(
          `<div><h3>Color Balance</h3><table><thead><tr><th>Color</th><th class="num">Pips</th><th class="num">Sources</th></tr></thead><tbody>${colorRows}</tbody></table></div>`,
        );
      }
      const roles = TAGS.filter((tag) => stats.tags[tag] > 0);
      if (roles.length > 0) {
        const roleRows = roles
          .map(
            (tag) =>
              `<tr><td>${escapeHtml(GUIDE_ROLE_LABELS[tag])}</td><td class="num">${stats.tags[tag]}</td></tr>`,
          )
          .join("");
        parts.push(
          `<div><h3>Roles</h3><table><thead><tr><th>Role</th><th class="num">Cards</th></tr></thead><tbody>${roleRows}</tbody></table></div>`,
        );
      }
      parts.push("</div>");
      if (odds !== null) {
        parts.push(
          `<h3>Opening Hand Odds</h3><ul><li><strong>2–5 lands:</strong> ${percent(odds.opening.playableLands)} (${percent(odds.opening.playableAfterFirstMulligan)} after 1st mulligan)</li><li><strong>At least 1 early ramp:</strong> ${percent(odds.opening.atLeastOneEarlyRamp)}</li><li><strong>2+ lands &amp; early ramp by turn 3:</strong> ${percent(odds.rampByTurn3.twoLandsAndEarlyRamp)}</li></ul>`,
        );
      }
      return `<section>${parts.join("\n")}</section>`;
    }
    case "tokens": {
      const items = section.tokens
        .map((token) => {
          const makers =
            token.madeBy.length > 0 ? ` — made by ${escapeHtml(token.madeBy.join(", "))}` : "";
          return `<li><strong>${escapeHtml(token.name)}</strong>${makers}</li>`;
        })
        .join("");
      return `<section>${heading}\n<ul>${items}</ul></section>`;
    }
    case "avoid": {
      const items = section.items
        .map((item) =>
          item.reason === ""
            ? `<li><strong>${escapeHtml(item.cardName)}</strong></li>`
            : `<li><strong>${escapeHtml(item.cardName)}</strong> — ${escapeHtml(item.reason)}</li>`,
        )
        .join("");
      return `<section>${heading}\n<ul>${items}</ul></section>`;
    }
    default:
      return assertNever(section);
  }
}

const GUIDE_STYLES = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
@page { margin: 0.5in; }
body {
  font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  color: #18181b;
  background: #ffffff;
  font-size: 0.94rem;
  line-height: 1.4;
  max-width: 58rem;
  margin: 0 auto;
  padding: 1.5rem 1.25rem 3rem;
}
header { border-bottom: 2px solid #27272a; padding-bottom: 0.5rem; margin-bottom: 1rem; }
h1 { margin: 0 0 0.25rem; font-size: 1.65rem; line-height: 1.15; }
.meta { color: #52525b; font-size: 0.85rem; margin: 0; }
h2 { font-size: 1.15rem; border-bottom: 1px solid #d4d4d8; padding-bottom: 0.15rem; margin: 1.35rem 0 0.5rem; break-after: avoid; }
h3 { font-size: 0.96rem; margin: 0.8rem 0 0.25rem; break-after: avoid; }
h4 { font-size: 0.9rem; margin: 0.6rem 0 0.2rem; break-after: avoid; }
p { margin: 0.35rem 0; }
ul, ol { margin: 0.25rem 0 0.5rem; padding-left: 1.25rem; }
li { margin: 0.12rem 0; }
nav.toc { background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 5px; padding: 0.6rem 0.9rem; margin-bottom: 1rem; }
nav.toc h2 { margin: 0 0 0.25rem; border: none; font-size: 0.92rem; }
nav.toc ul { list-style: none; padding-left: 0; margin: 0; columns: 2; column-gap: 1.25rem; }
nav.toc li { break-inside: avoid; margin: 0.08rem 0; font-size: 0.84rem; }
nav.toc li.sub { padding-left: 0.9rem; color: #52525b; }
a { color: #1d4ed8; text-decoration: none; }
a:hover { text-decoration: underline; }
.card-ref { font-weight: 500; }
.deck-groups { columns: 2; column-gap: 1.5rem; }
@media (max-width: 640px) { .deck-groups, nav.toc ul { columns: 1; } }
.deck-group { break-inside: avoid; margin-bottom: 0.75rem; }
.deck-group h3 { margin-top: 0; border-bottom: 1px solid #e4e4e7; padding-bottom: 0.1rem; }
.card-list { list-style: none; padding-left: 0; margin: 0; }
.card-row { padding: 0.12rem 0; border-bottom: 1px dotted #e4e4e7; break-inside: avoid; font-size: 0.86rem; }
.card-main { display: flex; align-items: baseline; gap: 0.3rem; }
.qty { font-variant-numeric: tabular-nums; color: #52525b; min-width: 1.45rem; }
.card-name { font-weight: 500; }
.mana { margin-left: auto; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.8rem; color: #3f3f46; white-space: nowrap; }
.card-oracle { margin-left: 1.75rem; font-size: 0.76rem; color: #3f3f46; line-height: 1.28; }
.card-type { font-weight: 500; }
.card-note { margin-left: 1.75rem; font-size: 0.78rem; color: #52525b; font-style: italic; line-height: 1.3; }
.stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr)); gap: 1rem; }
table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
th, td { padding: 0.18rem 0.35rem; border-bottom: 1px solid #e4e4e7; text-align: left; }
th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
@media print {
  body { max-width: none; padding: 0; font-size: 9pt; line-height: 1.32; }
  a { color: inherit; text-decoration: none; }
  nav.toc { background: none; border-color: #d4d4d8; }
  .deck-groups { columns: 2; column-gap: 1.2rem; }
}
`;

/** Renders a canonical GuideDocument as a self-contained, print-ready HTML5 file. */
export function renderGuideHtml(document: GuideDocument): string {
  const metaParts: string[] = [
    escapeHtml(document.formatLabel),
    `${document.cardCount} cards${document.sideboardCount > 0 ? ` (+${document.sideboardCount} sideboard)` : ""}`,
  ];
  if (document.commanderNames.length > 0) {
    metaParts.push(`Commander: ${escapeHtml(document.commanderNames.join(" & "))}`);
  }
  if (document.colorIdentity.length > 0) {
    metaParts.push(`Colors: ${document.colorIdentity.map((color) => `{${color}}`).join("")}`);
  }
  if (document.targetBracket !== null) {
    metaParts.push(
      `Target Bracket ${document.targetBracket} (${escapeHtml(BRACKET_NAMES[document.targetBracket])})`,
    );
  }
  if (document.estimatedBracket !== null) {
    metaParts.push(
      `Est. Bracket ${document.estimatedBracket} (${escapeHtml(BRACKET_NAMES[document.estimatedBracket])})`,
    );
  }
  metaParts.push(`By ${escapeHtml(document.ownerName)}`, escapeHtml(document.generatedAtIso));

  const tocHtml =
    document.includeToc && document.toc.length > 0
      ? `<nav class="toc" aria-label="Table of contents"><h2>Contents</h2><ul>${document.toc
          .map(
            (entry) =>
              `<li class="${entry.level === 2 ? "sub" : "top"}"><a href="#${escapeHtml(entry.id)}">${escapeHtml(entry.title)}</a></li>`,
          )
          .join("")}</ul></nav>`
      : "";

  const bodySections = document.sections
    .map((section) => renderSectionHtml(section, document.cardAnchors))
    .join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(document.deckName)} — Deck Guide</title>
<style>${GUIDE_STYLES}</style>
</head>
<body>
<header>
  <h1>${escapeHtml(document.deckName)}</h1>
  <p class="meta">${metaParts.join(" · ")}</p>
</header>
${tocHtml}
<main>
${bodySections}
</main>
</body>
</html>
`;
}
