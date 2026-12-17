"use client";

import { type Tag } from "@/shared/mtg";
import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { CardPreviewDialog, CardWithPreview } from "@/app/_components/card-preview";
import type { PrintingCard } from "@/modules/catalog";
import type {
  Bracket,
  BracketRule,
  DeckCombo,
  DeckLine,
  Format,
  Grouping,
  TokenLine,
} from "@/modules/decks";
import {
  bracketLine,
  estimateBracket,
  type GuideOptions,
  type GuideSection,
} from "@/modules/decks/client";
import { DeckGuideView, type SerializableGuide } from "../_components/deck-guide-view";
import type { GuideCardPreviewItem } from "../_components/deck-guide-primer";
import { usePreviewStepping } from "./builder/list/use-preview-stepping";
import { BracketPanel } from "./builder/bracket/bracket-panel";
import { DeckList } from "./builder/list/deck-list";
import { deckOrder } from "./builder/list/groups";
import type { ProblemInWords } from "./builder/derive";
import { StatsPanel } from "./builder/stats/stats-panel";
import { TestHandPanel } from "./builder/test-hand/test-hand-panel";
import { TokensPanel } from "./builder/tokens/tokens-panel";
import { Button } from "@/ui/button";
import { Card } from "@/ui/card";
import { Input } from "@/ui/field";
import { ManaText } from "@/ui/mtg/mana";

// Someone else's shared deck, read-only (design doc 21): its list (with hover & mobile floating
// card previews, quick Oracle text search, and card notes), integrated Deck Guide, statistics,
// bracket breakdown, test hands, and tokens.

export type SharedDeckGuideData = Readonly<{
  document: SerializableGuide;
  options: GuideOptions;
  markdown: string;
  basePath: string;
  downloadPath: string;
  backHref: string;
}>;

type SharedTab = "deck" | "guide" | "stats" | "test-hand" | "tokens";

function lineMatchesQuery(
  line: DeckLine,
  card: PrintingCard | undefined,
  normalizedQuery: string,
): boolean {
  if (line.name.toLowerCase().includes(normalizedQuery)) return true;
  if (line.role && line.role.toLowerCase().includes(normalizedQuery)) return true;
  if (line.note && line.note.toLowerCase().includes(normalizedQuery)) return true;
  if (line.tags?.some((tag) => tag.toLowerCase().includes(normalizedQuery))) return true;
  if (card !== undefined) {
    for (const face of card.faces) {
      if (face.name.toLowerCase().includes(normalizedQuery)) return true;
      if (face.typeLine.toLowerCase().includes(normalizedQuery)) return true;
      if (face.text.toLowerCase().includes(normalizedQuery)) return true;
    }
  }
  return false;
}

export function SharedDeckView(props: {
  lines: readonly DeckLine[];
  problems: readonly ProblemInWords[];
  cards: Readonly<Record<string, PrintingCard>>;
  format: Format;
  /** The bracket its owner is aiming for (design doc 31, section 5.3). */
  targetBracket: Bracket | null;
  seed: string;
  ownerName: string;
  yourCopies?: Readonly<Record<string, number>>;
  listText: string;
  /** The owner's grouping and headings (design doc 34, decision 4). */
  grouping: Grouping;
  headings: readonly string[];
  /** Tokens, emblems, and helper cards created by counted cards (design doc 42). */
  tokens?: readonly TokenLine[];
  /** Two-card combos detected in the deck (design doc 52). */
  combos?: readonly DeckCombo[];
  /** Integrated Deck Guide (Game Plan, Primer, Combos, Card Notes, Oracle Text, Print/Export). */
  guide?: SharedDeckGuideData;
  /** Initial active tab (e.g. from `?tab=guide`). */
  initialTab?: "deck" | "guide";
}) {
  const [activeTab, setActiveTab] = useState<SharedTab>(
    props.initialTab === "guide" && props.guide !== undefined ? "guide" : "deck",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [highlighted, setHighlightedRole] = useState<Tag | null>(null);
  const [highlightedRule, setHighlightedRule] = useState<BracketRule | null>(null);
  const [showTestHand, setShowTestHand] = useState(false);
  const [showTokens, setShowTokens] = useState(false);
  const tabRefs = useRef<Partial<Record<SharedTab, HTMLButtonElement | null>>>({});

  const setHighlighted = (tag: Tag | null) => {
    setHighlightedRole(tag);
    setHighlightedRule(null);
  };
  const highlightRule = (rule: BracketRule | null) => {
    setHighlightedRule(rule);
    setHighlightedRole(null);
  };

  const estimate = estimateBracket(props.format, props.lines.map(bracketLine), {
    combos: props.combos,
  });
  const highlightedNames = new Set(
    estimate?.findings.find((finding) => finding.rule === highlightedRule)?.cards ?? [],
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredLines = useMemo(() => {
    if (normalizedQuery === "") return props.lines;
    return props.lines.filter((line) =>
      lineMatchesQuery(line, props.cards[line.printingId], normalizedQuery),
    );
  }, [props.lines, props.cards, normalizedQuery]);

  const previewOrder = useMemo(
    () =>
      deckOrder(filteredLines, props.grouping, props.headings).filter(
        (line) => props.cards[line.printingId] !== undefined,
      ),
    [filteredLines, props.grouping, props.headings, props.cards],
  );
  const preview = usePreviewStepping(previewOrder, props.cards);

  const guideCardsByName = useMemo<Readonly<Record<string, GuideCardPreviewItem>>>(() => {
    const map: Record<string, GuideCardPreviewItem> = {};
    for (const line of props.lines) {
      const key = line.name.toLowerCase();
      if (map[key] !== undefined) continue;
      const printing = props.cards[line.printingId];
      if (printing === undefined) continue;
      map[key] = {
        printing,
        deckContext: { note: line.note, role: line.role, tags: line.tags },
      };
    }
    return map;
  }, [props.lines, props.cards]);

  const commanders = useMemo(
    () => props.lines.filter((line) => line.board === "commander"),
    [props.lines],
  );
  const planSection = useMemo(
    () =>
      props.guide?.document.sections.find(
        (section): section is Extract<GuideSection, { kind: "plan" }> => section.kind === "plan",
      ) ?? null,
    [props.guide],
  );
  const hasAtAGlance =
    planSection !== null && (planSection.plan !== null || planSection.winCons.length > 0);

  const { problems } = props;
  const problemsByName = new Map<string, string[]>();
  for (const problem of problems) {
    if (problem.name !== null) {
      problemsByName.set(problem.name, [...(problemsByName.get(problem.name) ?? []), problem.text]);
    }
  }

  const tokens = props.tokens ?? [];
  const hasTokens = tokens.length > 0;
  const totalCardCount = useMemo(
    () =>
      props.lines
        .filter((line) => line.board === "commander" || line.board === "main")
        .reduce((sum, line) => sum + line.quantity, 0),
    [props.lines],
  );

  const tabs: readonly Readonly<{
    id: SharedTab;
    label: string;
    mobileOnly?: boolean;
  }>[] = [
    { id: "deck", label: `Deck (${totalCardCount})` },
    ...(props.guide !== undefined ? [{ id: "guide" as const, label: "Guide & Notes" }] : []),
    { id: "stats", label: "Stats & Bracket", mobileOnly: true },
    { id: "test-hand", label: "Test Hand", mobileOnly: true },
    ...(hasTokens
      ? [{ id: "tokens" as const, label: `Tokens (${tokens.length})`, mobileOnly: true }]
      : []),
  ];

  function selectTab(next: SharedTab) {
    setActiveTab(next);
    tabRefs.current[next]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, currentIndex: number) {
    if (
      event.key !== "ArrowRight" &&
      event.key !== "ArrowLeft" &&
      event.key !== "Home" &&
      event.key !== "End"
    ) {
      return;
    }
    const visibleTabs = tabs.filter((tab) => {
      const el = tabRefs.current[tab.id];
      return el !== null && el !== undefined && el.offsetParent !== null;
    });
    if (visibleTabs.length === 0) return;
    const currentId = tabs[currentIndex]?.id;
    const visibleIndex = visibleTabs.findIndex((tab) => tab.id === currentId);
    if (visibleIndex === -1) return;

    event.preventDefault();
    let targetIndex = visibleIndex;
    if (event.key === "ArrowRight") targetIndex = (visibleIndex + 1) % visibleTabs.length;
    else if (event.key === "ArrowLeft")
      targetIndex = (visibleIndex - 1 + visibleTabs.length) % visibleTabs.length;
    else if (event.key === "Home") targetIndex = 0;
    else if (event.key === "End") targetIndex = visibleTabs.length - 1;

    const target = visibleTabs[targetIndex];
    if (target !== undefined) {
      selectTab(target.id);
      tabRefs.current[target.id]?.focus();
    }
  }

  const statsAndBracketContent = (
    <div className="flex flex-col gap-4">
      <section aria-label="Problems" className="text-sm">
        {problems.length === 0 ? (
          <p className="text-success-text">
            Ready to play: {props.ownerName} owns everything, and it follows the format&apos;s
            rules.
          </p>
        ) : (
          <ul className="text-warning-text flex flex-col gap-1">
            {problems
              .filter((problem) => problem.name === null)
              .map((problem) => (
                <li key={problem.text}>• {problem.text}</li>
              ))}
            {problemsByName.size > 0 && (
              <li>
                • {problemsByName.size} {problemsByName.size === 1 ? "card has" : "cards have"} a
                problem for {props.ownerName} (marked ⚠).
              </li>
            )}
          </ul>
        )}
      </section>
      {estimate !== null && (
        <BracketPanel
          estimate={estimate}
          target={props.targetBracket}
          highlighted={highlightedRule}
          onHighlight={highlightRule}
        />
      )}
      <StatsPanel
        lines={props.lines}
        format={props.format}
        highlighted={highlighted}
        onHighlight={setHighlighted}
      />
    </div>
  );

  return (
    <div className="flex flex-col gap-5">
      {hasAtAGlance && activeTab !== "guide" && (
        <Card className="flex flex-col gap-3 sm:flex-row sm:items-start print:hidden">
          {commanders.length > 0 && (
            <div className="flex shrink-0 gap-2">
              {commanders.map((line) => {
                const card = props.cards[line.printingId];
                if (card === undefined) return null;
                return (
                  <div key={line.oracleId} className="w-20 sm:w-24">
                    <CardWithPreview
                      printing={card}
                      deckContext={{ note: line.note, role: line.role, tags: line.tags }}
                      onOpenPreview={() => preview.open(line)}
                    />
                  </div>
                );
              })}
            </div>
          )}
          <div className="flex min-w-0 flex-1 flex-col gap-2 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-semibold">At a glance</h2>
                {props.guide !== undefined && props.guide.document.colorIdentity.length > 0 && (
                  <ManaText
                    text={props.guide.document.colorIdentity.map((color) => `{${color}}`).join("")}
                  />
                )}
              </div>
              {props.guide !== undefined && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => selectTab("guide")}
                >
                  Read full guide
                </Button>
              )}
            </div>
            {planSection.plan !== null && (
              <p className="text-muted line-clamp-3 leading-snug">
                <ManaText text={planSection.plan} />
              </p>
            )}
            {planSection.winCons.length > 0 && (
              <p className="text-xs leading-snug">
                <span className="font-medium">Win cons: </span>
                <span className="text-muted">
                  <ManaText text={planSection.winCons.slice(0, 2).join(" · ")} />
                </span>
              </p>
            )}
          </div>
        </Card>
      )}

      {/* Single-row horizontally scrollable tablist (Modern Web Guidance: no wrapped tab rows,
          underline indicator on aria-selected so selection never relies on color alone). */}
      <div
        role="tablist"
        aria-label="Shared deck views"
        className="border-border-subtle flex flex-nowrap gap-1 overflow-x-auto border-b print:hidden"
      >
        {tabs.map((tab, index) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                tabRefs.current[tab.id] = el;
              }}
              id={`shared-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => selectTab(tab.id)}
              onKeyDown={(event) => handleTabKeyDown(event, index)}
              className={`relative shrink-0 cursor-pointer px-3 py-2 text-sm whitespace-nowrap transition-colors ${
                tab.mobileOnly ? "lg:hidden" : ""
              } ${
                selected
                  ? "text-accent after:border-accent font-medium after:absolute after:inset-x-0 after:bottom-0 after:border-b-[3px]"
                  : "text-muted hover:text-foreground"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Guide tab */}
      {props.guide !== undefined && activeTab === "guide" && (
        <div role="tabpanel" aria-labelledby="shared-tab-guide">
          <DeckGuideView
            guide={props.guide.document}
            options={props.guide.options}
            markdown={props.guide.markdown}
            basePath={props.guide.basePath}
            downloadPath={props.guide.downloadPath}
            backHref={props.guide.backHref}
            cardsByName={guideCardsByName}
            embedded
          />
        </div>
      )}

      {/* Mobile-only Stats tab */}
      {activeTab === "stats" && (
        <div role="tabpanel" aria-labelledby="shared-tab-stats" className="lg:hidden">
          {statsAndBracketContent}
        </div>
      )}

      {/* Mobile-only Test Hand tab */}
      {activeTab === "test-hand" && (
        <div role="tabpanel" aria-labelledby="shared-tab-test-hand" className="lg:hidden">
          <TestHandPanel
            lines={props.lines}
            format={props.format}
            seed={props.seed}
            cards={props.cards}
          />
        </div>
      )}

      {/* Mobile-only Tokens tab */}
      {activeTab === "tokens" && hasTokens && (
        <div role="tabpanel" aria-labelledby="shared-tab-tokens" className="lg:hidden">
          <TokensPanel tokens={tokens} onClose={() => selectTab("deck")} />
        </div>
      )}

      {/* Deck tab (also shown on desktop lg+ if a mobile-only tab was active before resize) */}
      <div
        role="tabpanel"
        aria-labelledby="shared-tab-deck"
        className={
          activeTab === "deck"
            ? "flex flex-col gap-6 lg:flex-row lg:items-start"
            : activeTab === "guide"
              ? "hidden"
              : "hidden lg:flex lg:flex-row lg:items-start lg:gap-6"
        }
      >
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="shared-deck-filter" className="sr-only">
              Filter cards by name, Oracle text, role, or note
            </label>
            <Input
              id="shared-deck-filter"
              name="shared-deck-filter"
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder='Filter by name, Oracle text, or role (e.g. "destroy", "draw")…'
              className="min-w-0 flex-1"
            />
            {normalizedQuery !== "" && (
              <>
                <span className="text-muted text-xs tabular-nums">
                  {filteredLines.length} / {props.lines.length} cards
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setSearchQuery("")}
                >
                  Clear
                </Button>
              </>
            )}
          </div>

          {normalizedQuery !== "" && filteredLines.length === 0 ? (
            <p className="text-muted text-sm">No cards match &ldquo;{searchQuery.trim()}&rdquo;.</p>
          ) : (
            <DeckList
              lines={filteredLines}
              cards={props.cards}
              problemsByName={problemsByName}
              onChange={() => undefined}
              onSelect={preview.open}
              busy={false}
              highlighted={highlighted}
              highlightedNames={highlightedNames}
              readOnly
              yourCopies={props.yourCopies}
              grouping={props.grouping}
              headings={props.headings}
            />
          )}

          <details className="text-sm">
            <summary className="cursor-pointer underline">The list as text</summary>
            <p className="text-muted my-2 text-xs">
              Paste it into one of your decks to build your own version.
            </p>
            <textarea
              readOnly
              rows={10}
              aria-label="Deck list as text"
              value={props.listText}
              className="border-line w-full rounded-md border bg-transparent p-2 font-mono text-sm"
            />
          </details>
        </div>

        <aside
          aria-label="About the deck"
          className="hidden w-full flex-col gap-4 lg:flex lg:w-[26rem]"
        >
          {statsAndBracketContent}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              aria-expanded={showTestHand}
              onClick={() => setShowTestHand((value) => !value)}
              variant="secondary"
              size="sm"
            >
              {showTestHand ? "Hide test hand" : "Test hand"}
            </Button>
            {hasTokens && (
              <Button
                type="button"
                aria-expanded={showTokens}
                onClick={() => setShowTokens((value) => !value)}
                variant="secondary"
                size="sm"
              >
                {showTokens ? "Hide tokens" : `Tokens (${tokens.length})`}
              </Button>
            )}
          </div>
          {showTestHand && (
            <TestHandPanel
              lines={props.lines}
              format={props.format}
              seed={props.seed}
              cards={props.cards}
              onClose={() => setShowTestHand(false)}
            />
          )}
          {showTokens && hasTokens && (
            <TokensPanel tokens={tokens} onClose={() => setShowTokens(false)} />
          )}
        </aside>
      </div>

      {preview.card !== null && (
        <CardPreviewDialog
          printing={preview.card}
          deckContext={
            preview.line !== null
              ? { note: preview.line.note, role: preview.line.role, tags: preview.line.tags }
              : null
          }
          open={preview.card !== null}
          onClose={preview.close}
          stepping={preview.stepping}
        />
      )}
    </div>
  );
}
