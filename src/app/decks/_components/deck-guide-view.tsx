"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CardPreviewDialog } from "@/app/_components/card-preview";
import {
  BRACKET_NAMES,
  formatEstimatedBracket,
  guideQueryString,
  type GuideDocument,
  type GuideGrouping,
  type GuideOptions,
  type GuidePaper,
  type GuideSection,
} from "@/modules/decks/client";
import { Button, buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { Select } from "@/ui/field";
import { wrapIndex, type CardStepping } from "@/ui/mtg/card-art-logic";
import { ManaText } from "@/ui/mtg/mana";
import type { GuideCardPreviewHandler, GuideCardPreviewItem } from "./deck-guide-primer";
import { GuideSectionView } from "./deck-guide-sections";

// Interactive deck guide preview & export bar (design doc 79). Shared by /decks/[id]/guide,
// /d/[token]/guide, and embedded inside SharedDeckView. Controls hide under `@media print`
// so browser printing produces a clean handout.

export type SerializableGuide = Omit<GuideDocument, "cardAnchors"> &
  Readonly<{ cardAnchors: Readonly<Record<string, string>> }>;

type GuidePreset = Readonly<{
  id: string;
  label: string;
  description: string;
  patch: Partial<GuideOptions>;
}>;

const GUIDE_PRESETS: readonly GuidePreset[] = [
  {
    id: "quick",
    label: "Quick reference",
    description: "Game plan, primer, and combos (1–2 pages for the table)",
    patch: {
      includePlan: true,
      includePrimer: true,
      includeCombos: true,
      includeCardNotes: false,
      includeOracleText: false,
      includeStats: false,
      includeTokens: false,
      includeSideboard: false,
      includeMaybeboard: false,
      includeAvoid: false,
      includeToc: false,
    },
  },
  {
    id: "full",
    label: "Full handout",
    description: "Everything including card notes, Oracle text, stats, and tokens",
    patch: {
      includePlan: true,
      includePrimer: true,
      includeCombos: true,
      includeCardNotes: true,
      includeOracleText: true,
      includeStats: true,
      includeTokens: true,
      includeSideboard: true,
      includeMaybeboard: false,
      includeAvoid: false,
      includeToc: true,
    },
  },
  {
    id: "oracle",
    label: "Decklist + Oracle text",
    description: "Compact card list with full rules text and notes",
    patch: {
      includePlan: false,
      includePrimer: false,
      includeCombos: false,
      includeCardNotes: true,
      includeOracleText: true,
      includeStats: false,
      includeTokens: false,
      includeSideboard: true,
      includeMaybeboard: false,
      includeAvoid: false,
      includeToc: false,
    },
  },
];

function isPresetActive(options: GuideOptions, preset: GuidePreset): boolean {
  return Object.entries(preset.patch).every(
    ([key, value]) => options[key as keyof GuideOptions] === value,
  );
}

function isSectionVisible(section: GuideSection, options: GuideOptions): boolean {
  switch (section.kind) {
    case "plan":
      return options.includePlan;
    case "primer":
      return options.includePrimer;
    case "combos":
      return options.includeCombos;
    case "stats":
      return options.includeStats;
    case "tokens":
      return options.includeTokens;
    case "avoid":
      return options.includeAvoid;
    case "deckList":
      return true;
  }
}

type Props = Readonly<{
  guide: SerializableGuide;
  options: GuideOptions;
  markdown: string;
  basePath: string;
  downloadPath: string;
  backHref: string;
  /** Map of lowercase card name → printing + optional deck context for interactive previews. */
  cardsByName?: Readonly<Record<string, GuideCardPreviewItem>>;
  /** When embedded inside SharedDeckView, toggles filter sections client-side without navigation. */
  embedded?: boolean;
}>;

export function DeckGuideView(props: Props) {
  const {
    guide,
    markdown,
    basePath,
    downloadPath,
    backHref,
    cardsByName,
    embedded = false,
  } = props;
  const router = useRouter();
  const [localOptions, setLocalOptions] = useState<GuideOptions>(props.options);
  const options = embedded ? localOptions : props.options;
  const [copied, setCopied] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);

  const orderedPreviewItems = useMemo<readonly GuideCardPreviewItem[]>(() => {
    if (cardsByName === undefined) return [];
    const seen = new Set<string>();
    const list: GuideCardPreviewItem[] = [];
    const addByName = (name: string) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      const item = cardsByName[key];
      if (item !== undefined) {
        seen.add(key);
        list.push(item);
      }
    };
    for (const section of guide.sections) {
      if (section.kind === "deckList") {
        for (const commander of section.commanders) addByName(commander.name);
        for (const group of section.groups) {
          for (const entry of group.lines) addByName(entry.name);
        }
      }
    }
    for (const item of Object.values(cardsByName)) {
      addByName(item.printing.name);
    }
    return list;
  }, [cardsByName, guide.sections]);

  const cardPreview = useMemo<GuideCardPreviewHandler | undefined>(() => {
    if (cardsByName === undefined || orderedPreviewItems.length === 0) return undefined;
    const indexByName = new Map<string, number>();
    orderedPreviewItems.forEach((item, index) => {
      indexByName.set(item.printing.name.toLowerCase(), index);
    });
    return {
      byName: cardsByName,
      onSelectName: (name: string) => {
        const found = indexByName.get(name.toLowerCase());
        if (found !== undefined) setSelectedIndex(found);
      },
    };
  }, [cardsByName, orderedPreviewItems]);

  const activePreview =
    selectedIndex !== null ? (orderedPreviewItems[selectedIndex] ?? null) : null;
  const stepping: CardStepping | null =
    selectedIndex !== null && orderedPreviewItems.length > 1
      ? {
          position: selectedIndex + 1,
          total: orderedPreviewItems.length,
          onPrevious: () =>
            setSelectedIndex((current) => wrapIndex(current ?? 0, -1, orderedPreviewItems.length)),
          onNext: () =>
            setSelectedIndex((current) => wrapIndex(current ?? 0, 1, orderedPreviewItems.length)),
        }
      : null;

  function updateOptions(patch: Partial<GuideOptions>) {
    const next: GuideOptions = { ...options, ...patch };
    if (embedded) {
      setLocalOptions(next);
      return;
    }
    const query = guideQueryString(next);
    router.replace(query === "" ? basePath : `${basePath}?${query}`, { scroll: false });
  }

  function downloadHref(format: "md" | "html" | "pdf"): string {
    return `${downloadPath}?${guideQueryString(options, format)}`;
  }

  async function copyMarkdown() {
    try {
      await navigator.clipboard.writeText(markdown);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  const downloadLinkClass = buttonClass({ variant: "secondary", size: "sm" });

  const checkboxes: readonly Readonly<{
    key: keyof GuideOptions;
    label: string;
    checked: boolean;
  }>[] = [
    { key: "includeCardNotes", label: "Card notes", checked: options.includeCardNotes },
    { key: "includeOracleText", label: "Oracle text", checked: options.includeOracleText },
    { key: "includePlan", label: "Game plan", checked: options.includePlan },
    { key: "includePrimer", label: "Primer", checked: options.includePrimer },
    { key: "includeCombos", label: "Combos", checked: options.includeCombos },
    { key: "includeStats", label: "Deck stats", checked: options.includeStats },
    { key: "includeTokens", label: "Tokens", checked: options.includeTokens },
    { key: "includeSideboard", label: "Sideboard", checked: options.includeSideboard },
    { key: "includeMaybeboard", label: "Maybeboard", checked: options.includeMaybeboard },
    { key: "includeAvoid", label: "Cards to avoid", checked: options.includeAvoid },
    { key: "includeToc", label: "Table of contents", checked: options.includeToc },
  ];

  return (
    <div className="flex flex-col gap-6">
      <Card className="flex flex-col gap-4 print:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            {embedded ? (
              <h2 className="text-base font-semibold">Deck guide &amp; print options</h2>
            ) : (
              <h1 className="text-lg font-semibold">Deck guide: {guide.deckName}</h1>
            )}
            <p className="text-muted text-xs">
              Configure sections below, print a clean handout, or download as PDF, HTML, or
              Markdown.{" "}
              {embedded ? (
                <Link href={basePath} className="underline">
                  Open standalone guide
                </Link>
              ) : (
                <Link href={backHref} className="underline">
                  Back to the deck
                </Link>
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={() => window.print()}>
              Print
            </Button>
            <a href={downloadHref("pdf")} className={downloadLinkClass}>
              Download PDF
            </a>
            <a href={downloadHref("html")} className={downloadLinkClass}>
              Download HTML
            </a>
            <a href={downloadHref("md")} className={downloadLinkClass}>
              Download .md
            </a>
            <Button type="button" variant="secondary" size="sm" onClick={copyMarkdown}>
              {copied ? "Copied!" : "Copy Markdown"}
            </Button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-muted text-xs font-medium">Presets:</span>
          {GUIDE_PRESETS.map((preset) => {
            const active = isPresetActive(options, preset);
            return (
              <Button
                key={preset.id}
                type="button"
                size="sm"
                variant={active ? "primary" : "secondary"}
                title={preset.description}
                aria-pressed={active}
                onClick={() => updateOptions(preset.patch)}
              >
                {preset.label}
              </Button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-end gap-4">
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted font-medium">Deck list grouping</span>
            <Select
              value={options.grouping}
              onChange={(event) => updateOptions({ grouping: event.target.value as GuideGrouping })}
            >
              <option value="headings">Assigned headers, then card type (by cost)</option>
              <option value="type">Card type (by cost)</option>
              <option value="role">Card role (by cost)</option>
            </Select>
          </label>
          <label className="flex flex-col gap-1 text-xs">
            <span className="text-muted font-medium">PDF paper size</span>
            <Select
              value={options.paper}
              onChange={(event) => updateOptions({ paper: event.target.value as GuidePaper })}
            >
              <option value="letter">US Letter</option>
              <option value="a4">A4</option>
            </Select>
          </label>
        </div>

        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          {checkboxes.map((box) => (
            <label key={box.key} className="inline-flex cursor-pointer items-center gap-1.5">
              <input
                type="checkbox"
                checked={box.checked}
                onChange={(event) => updateOptions({ [box.key]: event.target.checked })}
              />
              <span>{box.label}</span>
            </label>
          ))}
        </div>
      </Card>

      <article className="flex flex-col gap-4 print:gap-3">
        <header className="border-border-subtle border-b-2 pb-3">
          <h1 className="text-2xl font-bold">{guide.deckName}</h1>
          <p className="text-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span>{guide.formatLabel}</span>
            <span>·</span>
            <span>
              {guide.cardCount} cards
              {guide.sideboardCount > 0 ? ` (+${guide.sideboardCount} sideboard)` : ""}
            </span>
            {guide.commanderNames.length > 0 && (
              <>
                <span>·</span>
                <span>Commander: {guide.commanderNames.join(" & ")}</span>
              </>
            )}
            {guide.colorIdentity.length > 0 && (
              <>
                <span>·</span>
                <ManaText text={guide.colorIdentity.map((color) => `{${color}}`).join("")} />
              </>
            )}
            {guide.targetBracket !== null && (
              <>
                <span>·</span>
                <span>
                  Target Bracket {guide.targetBracket} ({BRACKET_NAMES[guide.targetBracket]})
                </span>
              </>
            )}
            {guide.estimatedBracket !== null && (
              <>
                <span>·</span>
                <span>Est. Bracket {formatEstimatedBracket(guide.estimatedBracket)}</span>
              </>
            )}
            <span>·</span>
            <span>By {guide.ownerName}</span>
            <span>·</span>
            <span>{guide.generatedAtIso}</span>
          </p>
        </header>

        {(!embedded ? guide.includeToc : options.includeToc) && guide.toc.length > 0 && (
          <nav
            aria-label="Table of contents"
            className="border-border-subtle rounded-md border p-3 text-sm"
          >
            <h2 className="mb-2 text-sm font-semibold">Contents</h2>
            <ul className="columns-1 space-y-1 gap-x-6 sm:columns-2">
              {guide.toc.map((entry) => (
                <li
                  key={entry.id}
                  className={entry.level === 2 ? "text-muted pl-4" : "font-medium"}
                >
                  <a href={`#${entry.id}`} className="hover:underline">
                    {entry.title}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {guide.sections
          .filter((section) => !embedded || isSectionVisible(section, options))
          .map((section) => (
            <GuideSectionView
              key={section.id}
              section={section}
              cardAnchors={guide.cardAnchors}
              cardPreview={cardPreview}
              showOracleText={!embedded || options.includeOracleText}
              showCardNotes={!embedded || options.includeCardNotes}
            />
          ))}
      </article>

      {activePreview !== null && (
        <CardPreviewDialog
          printing={activePreview.printing}
          deckContext={activePreview.deckContext}
          open={activePreview !== null}
          onClose={() => setSelectedIndex(null)}
          stepping={stepping}
        />
      )}
    </div>
  );
}
