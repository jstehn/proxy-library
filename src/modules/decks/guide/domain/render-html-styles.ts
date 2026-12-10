// Self-contained stylesheet and CDN mana-font fallback snippet for HTML Deck Guide export.

export const MANA_FONT_CSS_URL = "https://cdn.jsdelivr.net/npm/mana-font@1.18.0/css/mana.min.css";

export const GUIDE_STYLES = `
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

export const MANA_FONT_SCRIPT = `<script>if(document.fonts&&document.fonts.load){document.fonts.load("1em Mana").then(function(loaded){if(loaded.length>0)document.documentElement.classList.add("has-mana-font");}).catch(function(){});}</script>`;
