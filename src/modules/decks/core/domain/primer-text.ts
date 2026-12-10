// The deck primer's text (design doc 61): a small, safe Markdown subset (headings, lists,
// fenced code blocks, blockquotes, horizontal rules, **bold**, *italic*, `code`, ~~strike~~,
// [links](https://...), [[Card Name]] links) read into blocks the page and deck guide render
// themselves, never as raw HTML, plus the "Card — reason" lines the profile editor uses. Pure.

/** A run of text inside a block: plain, formatted, code, link, or a [[Card Name]] link. */
export type PrimerInline =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "bold"; text: string }>
  | Readonly<{ kind: "italic"; text: string }>
  | Readonly<{ kind: "code"; text: string }>
  | Readonly<{ kind: "strike"; text: string }>
  | Readonly<{ kind: "link"; label: string; href: string }>
  | Readonly<{ kind: "card"; name: string }>;

export type PrimerBlock =
  | Readonly<{ kind: "heading"; level: 1 | 2 | 3 | 4; content: readonly PrimerInline[] }>
  | Readonly<{ kind: "list"; ordered?: boolean; items: readonly (readonly PrimerInline[])[] }>
  | Readonly<{ kind: "paragraph"; content: readonly PrimerInline[] }>
  | Readonly<{ kind: "codeBlock"; language: string | null; code: string }>
  | Readonly<{ kind: "blockquote"; content: readonly PrimerInline[] }>
  | Readonly<{ kind: "rule" }>;

/** The sections a primer starts with when the player asks for them. */
const SUGGESTED_SECTIONS = [
  "Plan",
  "How it wins",
  "Key cards",
  "Mulligan",
  "Turns 1–3",
  "Turns 4–6",
  "Late game",
  "Watch out for",
] as const;

const INLINE_PATTERN =
  /``([^`\n]+(?:`[^`\n]+)*)``|`([^`\n]+)`|\[\[([^\]]+)\]\]|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|\*\*(?!\s)([^*\n]*?\S)\*\*|~~(?!\s)([^~\n]*?\S)~~|\*(?!\s)([^*\n]*?\S)\*|(?<!\w)_(?!\s)([^_\n]*?\S)_(?!\w)/g;

const FORMATTED_GROUPS: readonly (readonly [number, "bold" | "strike" | "italic"])[] = [
  [6, "bold"],
  [7, "strike"],
  [8, "italic"],
  [9, "italic"],
];

/** Text split into plain, formatted, code, link, and [[Card Name]] runs. */
export function parseInline(text: string): PrimerInline[] {
  const runs: PrimerInline[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) runs.push({ kind: "text", text: text.slice(last, start) });
    if (match[1] !== undefined) {
      const raw = match[1];
      const code =
        raw.startsWith(" ") && raw.endsWith(" ") && raw.trim() !== "" ? raw.slice(1, -1) : raw;
      runs.push({ kind: "code", text: code });
    } else if (match[2] !== undefined) {
      runs.push({ kind: "code", text: match[2] });
    } else if (match[3] !== undefined) {
      runs.push({ kind: "card", name: match[3].trim() });
    } else if (match[4] !== undefined && match[5] !== undefined) {
      runs.push({ kind: "link", label: match[4], href: match[5] });
    } else {
      for (const [group, kind] of FORMATTED_GROUPS) {
        const matchedText = match[group];
        if (matchedText !== undefined) {
          runs.push({ kind, text: matchedText });
          break;
        }
      }
    }
    last = start + match[0].length;
  }
  if (last < text.length) runs.push({ kind: "text", text: text.slice(last) });
  return runs;
}

/** Plain text from a sequence of inline runs (for headings, TOC entries, and slugs). */
export function plainInlineText(runs: readonly PrimerInline[]): string {
  return runs
    .map((run) => {
      switch (run.kind) {
        case "card":
          return run.name;
        case "link":
          return run.label;
        case "text":
        case "bold":
        case "italic":
        case "code":
        case "strike":
          return run.text;
      }
    })
    .join("");
}

/** The primer's Markdown read into headings, lists, code blocks, quotes, rules, and paragraphs. */
export function parsePrimer(markdown: string): PrimerBlock[] {
  const blocks: PrimerBlock[] = [];
  let paragraph: string[] = [];
  let list: string[] = [];
  let listOrdered = false;
  let quote: string[] = [];
  let fence: { char: string; length: number; language: string | null; lines: string[] } | null =
    null;

  const flushParagraph = () => {
    if (paragraph.length > 0) {
      blocks.push({ kind: "paragraph", content: parseInline(paragraph.join(" ")) });
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list.length > 0) {
      blocks.push({
        kind: "list",
        ...(listOrdered ? { ordered: true } : {}),
        items: list.map(parseInline),
      });
      list = [];
      listOrdered = false;
    }
  };
  const flushQuote = () => {
    if (quote.length > 0) {
      blocks.push({ kind: "blockquote", content: parseInline(quote.join(" ")) });
      quote = [];
    }
  };
  const flushAll = () => {
    flushParagraph();
    flushList();
    flushQuote();
  };

  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();

    if (fence !== null) {
      if (
        line.length >= fence.length &&
        line.startsWith(fence.char.repeat(fence.length)) &&
        [...line].every((ch) => ch === fence?.char)
      ) {
        blocks.push({
          kind: "codeBlock",
          language: fence.language,
          code: fence.lines.join("\n"),
        });
        fence = null;
      } else {
        fence.lines.push(raw);
      }
      continue;
    }

    const fenceOpen = /^(`{3,}|~{3,})\s*([a-zA-Z0-9_+-]*)\s*$/.exec(line);
    if (fenceOpen !== null) {
      flushAll();
      const marks = fenceOpen[1] ?? "```";
      const language = (fenceOpen[2] ?? "").trim();
      fence = {
        char: marks[0] ?? "`",
        length: marks.length,
        language: language === "" ? null : language,
        lines: [],
      };
      continue;
    }

    const heading = /^(#{1,4})\s+(.+)$/.exec(line);
    const rule = /^(?:---+|\*\*\*+|___+)$/.exec(line);
    const blockquote = /^>\s?(.*)$/.exec(line);
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    const numbered = /^\d+\.\s+(.+)$/.exec(line);

    if (line === "") {
      flushAll();
    } else if (heading !== null) {
      flushAll();
      const marks = heading[1] ?? "##";
      const level: 1 | 2 | 3 | 4 =
        marks.length === 1 ? 1 : marks.length === 2 ? 2 : marks.length === 3 ? 3 : 4;
      blocks.push({
        kind: "heading",
        level,
        content: parseInline(heading[2] ?? ""),
      });
    } else if (rule !== null) {
      flushAll();
      blocks.push({ kind: "rule" });
    } else if (blockquote !== null) {
      flushParagraph();
      flushList();
      const text = (blockquote[1] ?? "").trim();
      if (text !== "") quote.push(text);
    } else if (bullet !== null) {
      flushParagraph();
      flushQuote();
      if (list.length > 0 && listOrdered) flushList();
      listOrdered = false;
      list.push(bullet[1] ?? "");
    } else if (numbered !== null) {
      flushParagraph();
      flushQuote();
      if (list.length > 0 && !listOrdered) flushList();
      listOrdered = true;
      list.push(numbered[1] ?? "");
    } else {
      flushList();
      flushQuote();
      paragraph.push(line);
    }
  }

  if (fence !== null) {
    blocks.push({
      kind: "codeBlock",
      language: fence.language,
      code: fence.lines.join("\n"),
    });
  }
  flushAll();
  return blocks;
}

/** The primer with a "## Section" heading added for each suggested section it doesn't have. */
export function withSuggestedSections(markdown: string): string {
  const present = new Set(
    [...markdown.matchAll(/^##\s+(.+)$/gm)].map((match) => (match[1] ?? "").trim().toLowerCase()),
  );
  const missing = SUGGESTED_SECTIONS.filter((section) => !present.has(section.toLowerCase()));
  if (missing.length === 0) return markdown;
  const additions = missing.map((section) => `## ${section}\n\n`).join("");
  const base = markdown.trimEnd();
  return base === "" ? additions.trimEnd() + "\n" : `${base}\n\n${additions.trimEnd()}\n`;
}

export type NamedLine = Readonly<{ cardName: string; reason: string }>;

/** "Card Name — reason" lines (also " - " or ": "); a line with no reason keeps an empty one. */
export function parseNamedLines(text: string): NamedLine[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .map((line) => {
      const separator = /\s+[—–-]\s+|:\s+/.exec(line);
      if (separator === null) return { cardName: line, reason: "" };
      return {
        cardName: line.slice(0, separator.index).trim(),
        reason: line.slice(separator.index + separator[0].length).trim(),
      };
    });
}

/** Named lines written back as text, one "Card Name — reason" per line. */
export function formatNamedLines(lines: readonly NamedLine[]): string {
  return lines
    .map((line) => (line.reason === "" ? line.cardName : `${line.cardName} — ${line.reason}`))
    .join("\n");
}

/** Non-empty trimmed lines of a textarea. */
export function nonEmptyLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
}
