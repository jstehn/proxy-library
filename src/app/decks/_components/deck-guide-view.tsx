"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  BRACKET_NAMES,
  guideQueryString,
  type GuideDocument,
  type GuideGrouping,
  type GuideOptions,
  type GuidePaper,
} from "@/modules/decks/client";
import { Button, buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { Select } from "@/ui/field";
import { ManaText } from "@/ui/mtg/mana";
import { GuideSectionView } from "./deck-guide-sections";

// Interactive deck guide preview & export bar (design doc 79). Shared by /decks/[id]/guide and
// /d/[token]/guide. Controls hide under `@media print` so browser printing produces a clean handout.

type SerializableGuide = Omit<GuideDocument, "cardAnchors"> &
  Readonly<{ cardAnchors: Readonly<Record<string, string>> }>;

type Props = Readonly<{
  guide: SerializableGuide;
  options: GuideOptions;
  markdown: string;
  basePath: string;
  downloadPath: string;
  backHref: string;
}>;

export function DeckGuideView(props: Props) {
  const { guide, options, markdown, basePath, downloadPath, backHref } = props;
  const router = useRouter();
  const [copied, setCopied] = useState(false);

  function updateOptions(patch: Partial<GuideOptions>) {
    const next: GuideOptions = { ...options, ...patch };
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
            <h1 className="text-lg font-semibold">Deck guide: {guide.deckName}</h1>
            <p className="text-muted text-xs">
              Configure sections below, print directly, or download as Markdown, HTML, or a
              bookmarked PDF.{" "}
              <Link href={backHref} className="underline">
                Back to the deck
              </Link>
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
                <span>
                  Est. Bracket {guide.estimatedBracket} ({BRACKET_NAMES[guide.estimatedBracket]})
                </span>
              </>
            )}
            <span>·</span>
            <span>By {guide.ownerName}</span>
            <span>·</span>
            <span>{guide.generatedAtIso}</span>
          </p>
        </header>

        {guide.includeToc && guide.toc.length > 0 && (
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

        {guide.sections.map((section) => (
          <GuideSectionView key={section.id} section={section} cardAnchors={guide.cardAnchors} />
        ))}
      </article>
    </div>
  );
}
