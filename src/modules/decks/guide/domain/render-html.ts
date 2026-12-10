import {
  BRACKET_NAMES,
  parseInline,
  splitSymbols,
  symbolArt,
  type PrimerBlock,
  type PrimerInline,
} from "@/modules/decks/core/client";
import { assertNever } from "@/shared/kernel";
import { COLORS, curveSlotLabel, TAGS } from "@/shared/mtg";
import {
  formatEstimatedBracket,
  GUIDE_ROLE_LABELS,
  type GuideCardEntry,
  type GuideDocument,
  type GuideSection,
} from "./build-guide";

// Emits a self-contained, print-ready HTML5 Deck Guide (design doc 79). Pure & XSS-safe.
// When `glyphPaths` is provided, embeds ONLY the SVG <symbol> paths used on this page (~5-8 KB,
// 100% offline, zero JS). Otherwise falls back to CDN mana-font with `{W}`/`{T}` text fallback.

const MANA_FONT_CSS_URL = "https://cdn.jsdelivr.net/npm/mana-font@1.18.0/css/mana.min.css";
const SPECIAL_MANA_CLASSES: Readonly<Record<string, string>> = {
  T: "tap",
  Q: "untap",
  "∞": "infinity",
  "½": "1-2",
};

export type ManaGlyphPath = Readonly<{ d: string; advance: number }>;
export type RenderGuideHtmlOptions = Readonly<{
  /** Vector glyph paths from `mana.svg` so only symbols used on the page are embedded inline. */
  glyphPaths?: ReadonlyMap<string, ManaGlyphPath>;
}>;

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function manaSlug(symbol: string): string {
  return SPECIAL_MANA_CLASSES[symbol] ?? symbol.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function svgGlyphGroup(
  glyph: ManaGlyphPath,
  centerX: number,
  centerY: number,
  scale: number,
  fill: string,
): string {
  const factor = (scale * 0.068).toFixed(5);
  const halfAdvance = Math.round(glyph.advance / 2);
  // mana.svg uses Y-up coordinates (ascent 960, descent -64 -> midpoint 448).
  return `<g transform="translate(${centerX},${centerY}) scale(${factor},-${factor}) translate(-${halfAdvance},-448)"><path d="${glyph.d}" fill="${fill}"/></g>`;
}

/** Builds a minimal `<svg><defs>...</defs></svg>` sprite containing ONLY `usedSymbols`. */
function buildSvgSprite(
  usedSymbols: ReadonlySet<string>,
  glyphPaths: ReadonlyMap<string, ManaGlyphPath>,
): string {
  const definitions: string[] = [];
  for (const symbol of usedSymbols) {
    const art = symbolArt(symbol);
    if (art === null) continue;
    const id = `ms-${manaSlug(symbol)}`;
    if (art.kind === "single") {
      const glyph = glyphPaths.get(art.glyph);
      if (glyph === undefined) continue;
      definitions.push(
        `<symbol id="${id}" viewBox="0 0 100 100"><circle cx="48" cy="52" r="47" fill="#111" opacity="0.22"/><circle cx="50" cy="50" r="47" fill="${art.background}"/>${svgGlyphGroup(glyph, 50, 50, art.scale, art.foreground)}</symbol>`,
      );
    } else {
      const first = glyphPaths.get(art.glyphs[0]);
      const second = glyphPaths.get(art.glyphs[1]);
      if (first === undefined || second === undefined) continue;
      const small = art.scale * 0.56;
      definitions.push(
        `<symbol id="${id}" viewBox="0 0 100 100"><circle cx="48" cy="52" r="47" fill="#111" opacity="0.22"/><circle cx="50" cy="50" r="47" fill="${art.backgrounds[0]}"/><path d="M 83.23 16.77 A 47 47 0 0 1 16.77 83.23 Z" fill="${art.backgrounds[1]}"/>${svgGlyphGroup(first, 32, 32, small, art.foreground)}${svgGlyphGroup(second, 68, 68, small, art.foreground)}</symbol>`,
      );
    }
  }
  if (definitions.length === 0) return "";
  return `<svg style="display:none" aria-hidden="true"><defs>${definitions.join("")}</defs></svg>`;
}

type ManaRenderer = (text: string) => string;

function makeManaRenderer(
  glyphPaths: ReadonlyMap<string, ManaGlyphPath> | undefined,
  usedSymbols: Set<string>,
): ManaRenderer {
  return function renderMana(text: string): string {
    return splitSymbols(text)
      .map((run) => {
        if (run.kind === "text") return escapeHtml(run.text);
        const art = symbolArt(run.symbol);
        if (art === null) return escapeHtml(`{${run.symbol}}`);
        const label = escapeHtml(`{${run.symbol}}`);
        const slug = manaSlug(run.symbol);
        if (glyphPaths !== undefined) {
          const hasPath =
            art.kind === "single"
              ? glyphPaths.has(art.glyph)
              : glyphPaths.has(art.glyphs[0]) && glyphPaths.has(art.glyphs[1]);
          if (hasPath) {
            usedSymbols.add(run.symbol);
            return `<svg class="ms-svg" viewBox="0 0 100 100" role="img" aria-label="${label}"><title>${label}</title><use href="#ms-${slug}"/></svg>`;
          }
        }
        const split = run.symbol.includes("/") ? " ms-split" : "";
        return `<span class="mana-sym" title="${label}"><i class="ms ms-${slug} ms-cost${split}" aria-hidden="true"></i><span class="mana-fallback">${label}</span></span>`;
      })
      .join("");
  };
}

function renderInlineHtml(
  runs: readonly PrimerInline[],
  cardAnchors: ReadonlyMap<string, string>,
  renderMana: ManaRenderer,
): string {
  return runs
    .map((run) => {
      switch (run.kind) {
        case "text":
          return renderMana(run.text);
        case "bold":
          return `<strong>${renderMana(run.text)}</strong>`;
        case "italic":
          return `<em>${renderMana(run.text)}</em>`;
        case "code":
          return `<code>${escapeHtml(run.text)}</code>`;
        case "strike":
          return `<del>${renderMana(run.text)}</del>`;
        case "link":
          return `<a href="${escapeHtml(run.href)}" rel="noopener noreferrer">${escapeHtml(run.label)}</a>`;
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

function renderInlineMarkdownHtml(
  text: string,
  cardAnchors: ReadonlyMap<string, string>,
  renderMana: ManaRenderer,
): string {
  return renderInlineHtml(parseInline(text), cardAnchors, renderMana);
}

function renderPrimerHtml(
  blocks: readonly PrimerBlock[],
  headingIds: readonly string[],
  cardAnchors: ReadonlyMap<string, string>,
  renderMana: ManaRenderer,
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
          return `<${tag}${idAttr}>${renderInlineHtml(block.content, cardAnchors, renderMana)}</${tag}>`;
        }
        case "paragraph":
          return `<p>${renderInlineHtml(block.content, cardAnchors, renderMana)}</p>`;
        case "list": {
          const tag = block.ordered ? "ol" : "ul";
          return `<${tag}>${block.items.map((item) => `<li>${renderInlineHtml(item, cardAnchors, renderMana)}</li>`).join("")}</${tag}>`;
        }
        case "codeBlock": {
          const langAttr =
            block.language !== null ? ` class="language-${escapeHtml(block.language)}"` : "";
          return `<pre><code${langAttr}>${escapeHtml(block.code)}</code></pre>`;
        }
        case "blockquote":
          return `<blockquote><p>${renderInlineHtml(block.content, cardAnchors, renderMana)}</p></blockquote>`;
        case "rule":
          return "<hr>";
        default:
          return assertNever(block);
      }
    })
    .join("\n");
}

function renderCardEntry(
  entry: GuideCardEntry,
  cardAnchors: ReadonlyMap<string, string>,
  renderMana: ManaRenderer,
): string {
  const cost =
    entry.manaCost !== ""
      ? `<span class="mana">${renderMana(entry.manaCost)}</span>`
      : entry.producedMana.length > 0
        ? `<span class="mana land-mana" title="Produces mana">→ ${renderMana(entry.producedMana.map((color) => `{${color}}`).join(""))}</span>`
        : "";
  const oracle =
    entry.oracleText !== null
      ? `<div class="card-oracle"><span class="card-type">${escapeHtml(entry.typeLine)}${entry.printedStats !== null ? ` (${escapeHtml(entry.printedStats)})` : ""}</span> — ${renderMana(entry.oracleText.replace(/\s*\n\s*/g, " · "))}</div>`
      : "";
  const note =
    entry.note !== null
      ? `<div class="card-note">${renderInlineMarkdownHtml(entry.note, cardAnchors, renderMana)}</div>`
      : "";
  return `<li id="${escapeHtml(entry.anchorId)}" class="card-row"><div class="card-main"><span class="qty">${entry.quantity}x</span> <span class="card-name">${escapeHtml(entry.name)}</span>${cost}</div>${oracle}${note}</li>`;
}

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function renderSectionHtml(
  section: GuideSection,
  cardAnchors: ReadonlyMap<string, string>,
  renderMana: ManaRenderer,
): string {
  const heading = `<h2 id="${escapeHtml(section.id)}">${escapeHtml(section.title)}</h2>`;

  switch (section.kind) {
    case "plan": {
      const parts: string[] = [heading];
      if (section.plan !== null) {
        parts.push(`<p>${renderInlineMarkdownHtml(section.plan, cardAnchors, renderMana)}</p>`);
      }
      if (section.winCons.length > 0) {
        parts.push(
          `<h3>Win Conditions</h3><ul>${section.winCons.map((item) => `<li>${renderInlineMarkdownHtml(item, cardAnchors, renderMana)}</li>`).join("")}</ul>`,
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
                : `<li>${name} — ${renderInlineMarkdownHtml(item.reason, cardAnchors, renderMana)}</li>`;
            })
            .join("")}</ul>`,
        );
      }
      if (section.mulligan !== null) {
        parts.push(
          `<h3>Mulligan Guide</h3><p>${renderInlineMarkdownHtml(section.mulligan, cardAnchors, renderMana)}</p>`,
        );
      }
      if (section.pilotNotes !== null) {
        parts.push(
          `<h3>Pilot Notes</h3><p>${renderInlineMarkdownHtml(section.pilotNotes, cardAnchors, renderMana)}</p>`,
        );
      }
      return `<section>${parts.join("\n")}</section>`;
    }
    case "primer":
      return `<section>${heading}\n${renderPrimerHtml(section.blocks, section.headingIds, cardAnchors, renderMana)}</section>`;
    case "combos": {
      const parts: string[] = [heading];
      if (section.declared.length > 0) {
        parts.push(
          `<h3>Declared Combos</h3><ul>${section.declared.map((combo) => `<li>${renderInlineMarkdownHtml(combo, cardAnchors, renderMana)}</li>`).join("")}</ul>`,
        );
      }
      if (section.detected.length > 0) {
        parts.push(
          `<h3>Detected Two-Card Combos</h3><ul>${section.detected
            .map((combo) => {
              const produces =
                combo.produces.length > 0 ? ` — ${renderMana(combo.produces.join(", "))}` : "";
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
          `<div class="deck-group"><h3>Commander (${section.commanders.length})</h3><ul class="card-list">${section.commanders.map((entry) => renderCardEntry(entry, cardAnchors, renderMana)).join("")}</ul></div>`,
        );
      }
      for (const group of section.groups) {
        groupHtml.push(
          `<div class="deck-group"><h3 id="${escapeHtml(group.id)}">${escapeHtml(group.title)} (${group.cardCount})</h3><ul class="card-list">${group.lines.map((entry) => renderCardEntry(entry, cardAnchors, renderMana)).join("")}</ul></div>`,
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
              `<tr><td>${renderMana(`{${color}}`)}</td><td class="num">${stats.pips[color]}</td><td class="num">${stats.sources[color]}</td></tr>`,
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
            : `<li><strong>${escapeHtml(item.cardName)}</strong> — ${renderInlineMarkdownHtml(item.reason, cardAnchors, renderMana)}</li>`,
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
code {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.86em;
  background: #f4f4f5;
  border: 1px solid #e4e4e7;
  border-radius: 3px;
  padding: 0.05em 0.3em;
}
pre {
  background: #f4f4f5;
  border: 1px solid #e4e4e7;
  border-radius: 5px;
  padding: 0.6rem 0.8rem;
  margin: 0.45rem 0;
  overflow-x: auto;
  line-height: 1.35;
  break-inside: avoid;
}
pre code { background: none; border: none; border-radius: 0; padding: 0; font-size: 0.84rem; }
blockquote {
  border-left: 3px solid #d4d4d8;
  margin: 0.45rem 0;
  padding: 0.1rem 0 0.1rem 0.8rem;
  color: #52525b;
}
blockquote p { margin: 0; }
hr { border: none; border-top: 1px solid #d4d4d8; margin: 0.9rem 0; }
nav.toc { background: #f4f4f5; border: 1px solid #e4e4e7; border-radius: 5px; padding: 0.6rem 0.9rem; margin-bottom: 1rem; }
nav.toc h2 { margin: 0 0 0.25rem; border: none; font-size: 0.92rem; }
nav.toc ul { list-style: none; padding-left: 0; margin: 0; columns: 2; column-gap: 1.25rem; }
nav.toc li { break-inside: avoid; margin: 0.08rem 0; font-size: 0.84rem; }
nav.toc li.sub { padding-left: 0.9rem; color: #52525b; }
a { color: #1d4ed8; text-decoration: none; }
a:hover { text-decoration: underline; }
.card-ref { font-weight: 500; }
.ms-svg { display: inline-block; width: 1.05em; height: 1.05em; vertical-align: -0.16em; margin: 0 0.04em; }
.mana-sym .ms { display: none; font-size: 0.92em; vertical-align: -0.06em; margin: 0 0.04em; }
.mana-sym .mana-fallback { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.86em; }
.has-mana-font .mana-sym .ms { display: inline-block; }
.has-mana-font .mana-sym .mana-fallback { display: none; }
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
  code { background: none; border-color: #d4d4d8; }
  pre { background: none; border-color: #d4d4d8; white-space: pre-wrap; word-break: break-word; }
  .deck-groups { columns: 2; column-gap: 1.2rem; }
}
`;

const MANA_FONT_SCRIPT = `<script>if(document.fonts&&document.fonts.load){document.fonts.load("1em Mana").then(function(loaded){if(loaded.length>0)document.documentElement.classList.add("has-mana-font");}).catch(function(){});}</script>`;

/** Renders a canonical GuideDocument as a self-contained, print-ready HTML5 file. */
export function renderGuideHtml(
  document: GuideDocument,
  options: RenderGuideHtmlOptions = {},
): string {
  const usedSymbols = new Set<string>();
  const renderMana = makeManaRenderer(options.glyphPaths, usedSymbols);

  const metaParts: string[] = [
    escapeHtml(document.formatLabel),
    `${document.cardCount} cards${document.sideboardCount > 0 ? ` (+${document.sideboardCount} sideboard)` : ""}`,
  ];
  if (document.commanderNames.length > 0) {
    metaParts.push(`Commander: ${escapeHtml(document.commanderNames.join(" & "))}`);
  }
  if (document.colorIdentity.length > 0) {
    metaParts.push(
      `Colors: ${renderMana(document.colorIdentity.map((color) => `{${color}}`).join(""))}`,
    );
  }
  if (document.targetBracket !== null) {
    metaParts.push(
      `Target Bracket ${document.targetBracket} (${escapeHtml(BRACKET_NAMES[document.targetBracket])})`,
    );
  }
  if (document.estimatedBracket !== null) {
    metaParts.push(`Est. Bracket ${escapeHtml(formatEstimatedBracket(document.estimatedBracket))}`);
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
    .map((section) => renderSectionHtml(section, document.cardAnchors, renderMana))
    .join("\n");

  const spriteSvg =
    options.glyphPaths !== undefined ? buildSvgSprite(usedSymbols, options.glyphPaths) : "";
  const cdnFallbackHead =
    options.glyphPaths === undefined
      ? `<link rel="stylesheet" href="${MANA_FONT_CSS_URL}">\n${MANA_FONT_SCRIPT}\n`
      : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(document.deckName)} — Deck Guide</title>
${cdnFallbackHead}<style>${GUIDE_STYLES}</style>
</head>
<body>
${spriteSvg}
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
