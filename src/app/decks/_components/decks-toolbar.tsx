"use client";
import type { Format } from "@/modules/decks";
import { COLORS } from "@/shared/mtg";
import { Button } from "@/ui/button";
import { Card } from "@/ui/card";
import { Input, Select } from "@/ui/field";
import { ManaText } from "@/ui/mtg/mana";
import { FORMAT_LABELS } from "../labels";
import {
  DEFAULT_DECK_FILTER_STATE,
  hasActiveToolbarFilters,
  type ColorFilter,
  type DeckFilterState,
  type DeckSort,
  type OwnershipFilter,
} from "./filter-decks";

export type ViewMode = "grid" | "list";

const COLOR_FILTERS: readonly ColorFilter[] = [...COLORS, "C"];
const COLOR_LABELS: Readonly<Record<ColorFilter, string>> = {
  W: "White",
  U: "Blue",
  B: "Black",
  R: "Red",
  G: "Green",
  C: "Colorless",
};

type DecksToolbarProps = Readonly<{
  filters: DeckFilterState;
  onChangeFilters: (updater: (previous: DeckFilterState) => DeckFilterState) => void;
  formatsPresent: readonly Format[];
  allTags: readonly string[];
  pinnedCount: number;
  visibleCount: number;
  viewMode: ViewMode;
  onChooseViewMode: (next: ViewMode) => void;
}>;

export function DecksToolbar(props: DecksToolbarProps) {
  const {
    filters,
    onChangeFilters,
    formatsPresent,
    allTags,
    pinnedCount,
    visibleCount,
    viewMode,
    onChooseViewMode,
  } = props;

  function toggleColor(color: ColorFilter) {
    onChangeFilters((previous) => {
      if (color === "C") {
        return { ...previous, colors: previous.colors.includes("C") ? [] : ["C"] };
      }
      const withoutColorless = previous.colors.filter((entry) => entry !== "C");
      const next = withoutColorless.includes(color)
        ? withoutColorless.filter((entry) => entry !== color)
        : [...withoutColorless, color];
      return { ...previous, colors: next };
    });
  }

  const filtersActive = hasActiveToolbarFilters(filters);

  return (
    <Card padding="md" className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={filters.query}
          onChange={(event) =>
            onChangeFilters((previous) => ({ ...previous, query: event.target.value }))
          }
          placeholder="Search decks, commanders, or tags…"
          aria-label="Search decks"
          controlSize="sm"
          className="min-w-48 flex-1"
        />

        <Select
          aria-label="Filter by format"
          controlSize="sm"
          value={filters.selectedFormat ?? ""}
          onChange={(event) => {
            const next = event.target.value;
            onChangeFilters((previous) => ({
              ...previous,
              selectedFormat: next === "" ? null : (next as Format),
            }));
          }}
        >
          <option value="">All formats</option>
          {formatsPresent.map((format) => (
            <option key={format} value={format}>
              {FORMAT_LABELS[format]}
            </option>
          ))}
        </Select>

        {allTags.length > 0 && (
          <Select
            aria-label="Filter by tag"
            controlSize="sm"
            value={filters.tag}
            onChange={(event) =>
              onChangeFilters((previous) => ({ ...previous, tag: event.target.value }))
            }
          >
            <option value="">All tags</option>
            {allTags.map((tag) => (
              <option key={tag} value={tag}>
                #{tag}
              </option>
            ))}
          </Select>
        )}

        <Select
          aria-label="Filter by ownership"
          controlSize="sm"
          value={filters.ownership}
          onChange={(event) =>
            onChangeFilters((previous) => ({
              ...previous,
              ownership: event.target.value as OwnershipFilter,
            }))
          }
        >
          <option value="all">Any ownership</option>
          <option value="owned">All owned</option>
          <option value="short">Short cards</option>
        </Select>

        <Select
          aria-label="Sort decks"
          controlSize="sm"
          value={filters.sort}
          onChange={(event) =>
            onChangeFilters((previous) => ({ ...previous, sort: event.target.value as DeckSort }))
          }
        >
          <option value="updated">Recently updated</option>
          <option value="name">Name (A–Z)</option>
          <option value="cards">Most cards</option>
          <option value="short">Most short</option>
        </Select>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1" role="group" aria-label="Color identity">
            {COLOR_FILTERS.map((color) => {
              const active = filters.colors.includes(color);
              return (
                <button
                  key={color}
                  type="button"
                  aria-pressed={active}
                  aria-label={COLOR_LABELS[color]}
                  title={COLOR_LABELS[color]}
                  onClick={() => toggleColor(color)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full border text-xs transition ${
                    active
                      ? "border-accent bg-surface ring-accent/40 ring-2"
                      : "border-border-subtle opacity-65 hover:opacity-100"
                  }`}
                >
                  <ManaText text={`{${color}}`} />
                </button>
              );
            })}
          </div>

          {pinnedCount > 0 && (
            <button
              type="button"
              aria-pressed={filters.pinnedOnly}
              onClick={() =>
                onChangeFilters((previous) => ({ ...previous, pinnedOnly: !previous.pinnedOnly }))
              }
              className={`rounded-full border px-2.5 py-1 text-xs font-medium transition ${
                filters.pinnedOnly
                  ? "bg-accent text-accent-foreground border-accent"
                  : "border-line text-muted hover:bg-surface hover:text-foreground"
              }`}
            >
              ★ Pinned
            </button>
          )}

          {filtersActive && (
            <Button
              type="button"
              variant="quiet"
              size="xs"
              onClick={() =>
                onChangeFilters((previous) => ({
                  ...DEFAULT_DECK_FILTER_STATE,
                  folderView: previous.folderView,
                  sort: previous.sort,
                }))
              }
            >
              Clear filters
            </Button>
          )}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-muted text-xs">
            {visibleCount} {visibleCount === 1 ? "deck" : "decks"}
          </span>
          <div
            className="border-line rounded-control inline-flex overflow-hidden border"
            role="group"
            aria-label="Layout"
          >
            <button
              type="button"
              aria-pressed={viewMode === "grid"}
              onClick={() => onChooseViewMode("grid")}
              className={`px-2.5 py-1 text-xs font-medium transition ${
                viewMode === "grid"
                  ? "bg-accent text-accent-foreground"
                  : "text-muted hover:bg-surface hover:text-foreground"
              }`}
            >
              Grid
            </button>
            <button
              type="button"
              aria-pressed={viewMode === "list"}
              onClick={() => onChooseViewMode("list")}
              className={`border-line border-l px-2.5 py-1 text-xs font-medium transition ${
                viewMode === "list"
                  ? "bg-accent text-accent-foreground"
                  : "text-muted hover:bg-surface hover:text-foreground"
              }`}
            >
              List
            </button>
          </div>
        </div>
      </div>
    </Card>
  );
}
