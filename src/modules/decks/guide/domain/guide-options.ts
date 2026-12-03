// Viewer-chosen options for a printable/exportable deck guide (design doc 79). Pure.

export const GUIDE_GROUPINGS = ["headings", "type", "role"] as const;
export type GuideGrouping = (typeof GUIDE_GROUPINGS)[number];

export const GUIDE_FORMATS = ["md", "html", "pdf"] as const;
export type GuideFormat = (typeof GUIDE_FORMATS)[number];

export const GUIDE_PAPERS = ["letter", "a4"] as const;
export type GuidePaper = (typeof GUIDE_PAPERS)[number];

export type GuideOptions = Readonly<{
  /** Default: assigned headings (sorted by mana value), then card type (sorted by mana value). */
  grouping: GuideGrouping;
  includeCardNotes: boolean;
  includeOracleText: boolean;
  includePlan: boolean;
  includePrimer: boolean;
  includeCombos: boolean;
  includeStats: boolean;
  includeTokens: boolean;
  includeAvoid: boolean;
  includeSideboard: boolean;
  includeMaybeboard: boolean;
  includeToc: boolean;
  paper: GuidePaper;
}>;

export const DEFAULT_GUIDE_OPTIONS: GuideOptions = {
  grouping: "headings",
  includeCardNotes: true,
  includeOracleText: false,
  includePlan: true,
  includePrimer: true,
  includeCombos: true,
  includeStats: true,
  includeTokens: true,
  includeAvoid: false,
  includeSideboard: true,
  includeMaybeboard: false,
  includeToc: true,
  paper: "letter",
};

type ParamSource = URLSearchParams | Readonly<Record<string, string | string[] | undefined>>;

function readParam(source: ParamSource, key: string): string | undefined {
  if (source instanceof URLSearchParams) {
    return source.get(key) ?? undefined;
  }
  const value = source[key];
  return Array.isArray(value) ? value[0] : value;
}

function readBoolean(source: ParamSource, key: string, fallback: boolean): boolean {
  const raw = readParam(source, key);
  if (raw === "1" || raw === "true") return true;
  if (raw === "0" || raw === "false") return false;
  return fallback;
}

function readGrouping(raw: string | undefined): GuideGrouping {
  if (raw === "type" || raw === "role" || raw === "headings") return raw;
  return DEFAULT_GUIDE_OPTIONS.grouping;
}

function readPaper(raw: string | undefined): GuidePaper {
  if (raw === "a4" || raw === "letter") return raw;
  return DEFAULT_GUIDE_OPTIONS.paper;
}

/** Parses guide options from URL search parameters, falling back to sensible defaults. */
export function guideOptionsFrom(source: ParamSource): GuideOptions {
  return {
    grouping: readGrouping(readParam(source, "grouping")),
    includeCardNotes: readBoolean(source, "notes", DEFAULT_GUIDE_OPTIONS.includeCardNotes),
    includeOracleText: readBoolean(source, "oracle", DEFAULT_GUIDE_OPTIONS.includeOracleText),
    includePlan: readBoolean(source, "plan", DEFAULT_GUIDE_OPTIONS.includePlan),
    includePrimer: readBoolean(source, "primer", DEFAULT_GUIDE_OPTIONS.includePrimer),
    includeCombos: readBoolean(source, "combos", DEFAULT_GUIDE_OPTIONS.includeCombos),
    includeStats: readBoolean(source, "stats", DEFAULT_GUIDE_OPTIONS.includeStats),
    includeTokens: readBoolean(source, "tokens", DEFAULT_GUIDE_OPTIONS.includeTokens),
    includeAvoid: readBoolean(source, "avoid", DEFAULT_GUIDE_OPTIONS.includeAvoid),
    includeSideboard: readBoolean(source, "sideboard", DEFAULT_GUIDE_OPTIONS.includeSideboard),
    includeMaybeboard: readBoolean(source, "maybeboard", DEFAULT_GUIDE_OPTIONS.includeMaybeboard),
    includeToc: readBoolean(source, "toc", DEFAULT_GUIDE_OPTIONS.includeToc),
    paper: readPaper(readParam(source, "paper")),
  };
}

/** Parses the download format query parameter, defaulting to Markdown. */
export function guideFormatFrom(source: ParamSource): GuideFormat {
  const raw = readParam(source, "format");
  if (raw === "md" || raw === "html" || raw === "pdf") return raw;
  return "md";
}

/** Serializes guide options to URL query parameters (omitting defaults for cleaner URLs). */
export function guideQueryString(options: GuideOptions, format?: GuideFormat): string {
  const parameters = new URLSearchParams();
  if (format !== undefined) parameters.set("format", format);
  if (options.grouping !== DEFAULT_GUIDE_OPTIONS.grouping) {
    parameters.set("grouping", options.grouping);
  }
  const flag = (key: string, current: boolean, fallback: boolean) => {
    if (current !== fallback) parameters.set(key, current ? "1" : "0");
  };
  flag("notes", options.includeCardNotes, DEFAULT_GUIDE_OPTIONS.includeCardNotes);
  flag("oracle", options.includeOracleText, DEFAULT_GUIDE_OPTIONS.includeOracleText);
  flag("plan", options.includePlan, DEFAULT_GUIDE_OPTIONS.includePlan);
  flag("primer", options.includePrimer, DEFAULT_GUIDE_OPTIONS.includePrimer);
  flag("combos", options.includeCombos, DEFAULT_GUIDE_OPTIONS.includeCombos);
  flag("stats", options.includeStats, DEFAULT_GUIDE_OPTIONS.includeStats);
  flag("tokens", options.includeTokens, DEFAULT_GUIDE_OPTIONS.includeTokens);
  flag("avoid", options.includeAvoid, DEFAULT_GUIDE_OPTIONS.includeAvoid);
  flag("sideboard", options.includeSideboard, DEFAULT_GUIDE_OPTIONS.includeSideboard);
  flag("maybeboard", options.includeMaybeboard, DEFAULT_GUIDE_OPTIONS.includeMaybeboard);
  flag("toc", options.includeToc, DEFAULT_GUIDE_OPTIONS.includeToc);
  if (options.paper !== DEFAULT_GUIDE_OPTIONS.paper) {
    parameters.set("paper", options.paper);
  }
  return parameters.toString();
}

/** A safe attachment filename for a deck guide download (invariant 8). */
export function safeGuideFileName(deckName: string, format: GuideFormat): string {
  const cleaned = deckName
    .replace(/[^\w -]+/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase();
  const base = cleaned === "" ? "deck" : cleaned;
  return `${base}-guide.${format}`;
}
