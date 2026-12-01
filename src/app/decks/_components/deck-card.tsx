"use client";
import Link from "next/link";
import type { DeckSummary } from "@/modules/decks";
import type { ManaColor } from "@/shared/mtg";
import { Badge } from "@/ui/badge";
import { Card } from "@/ui/card";
import { LocalTime } from "@/ui/local-time";
import { CardImage } from "@/ui/mtg/card-image";
import { ManaText } from "@/ui/mtg/mana";
import { FORMAT_LABELS } from "../labels";
import { DeckActionsMenu, type DeckQuickHandlers } from "./deck-actions-menu";

const COLOR_SWATCH: Readonly<Record<ManaColor, string>> = {
  W: "#f5eedc",
  U: "#2563eb",
  B: "#3f3f46",
  R: "#dc2626",
  G: "#15803d",
};

const SHORT_BADGE =
  "rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-800 dark:bg-red-950 dark:text-red-200";
const DRAFT_BADGE =
  "rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-800 dark:bg-violet-950 dark:text-violet-200";
const FOLDER_CHIP =
  "border-line text-muted hover:bg-surface rounded-control border px-1.5 py-0.5 text-[11px]";

function identityBannerBackground(colors: readonly ManaColor[]): string {
  if (colors.length === 0) {
    return "linear-gradient(135deg, color-mix(in srgb, var(--surface-raised) 85%, var(--line)), var(--surface))";
  }
  if (colors.length === 1) {
    const color = COLOR_SWATCH[colors[0]];
    return `linear-gradient(135deg, ${color}44, ${color}18)`;
  }
  const stops = colors.map((color) => `${COLOR_SWATCH[color]}40`).join(", ");
  return `linear-gradient(135deg, ${stops})`;
}

export function DeckColorPips(props: Readonly<{ colors: readonly ManaColor[]; cards: number }>) {
  const { colors, cards } = props;
  if (colors.length === 0) {
    if (cards === 0) return null;
    return (
      <span className="inline-flex shrink-0 items-center gap-0.5 text-xs" aria-label="Colorless">
        <ManaText text="{C}" />
      </span>
    );
  }
  const text = colors.map((color) => `{${color}}`).join("");
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 text-xs">
      <ManaText text={text} />
    </span>
  );
}

type DeckCardProps = Readonly<{
  deck: DeckSummary;
  folderName: string | null;
  busy?: boolean;
  onSelectTag: (tag: string) => void;
  onSelectFolder: (folderId: number) => void;
  handlers: DeckQuickHandlers;
}>;

export function DeckCard(props: DeckCardProps) {
  const { deck, folderName, busy = false, onSelectTag, onSelectFolder, handlers } = props;
  const leadCommander = deck.commanders[0];
  const folderId = deck.folderId;

  return (
    <Card
      as="article"
      className="hover:border-line flex flex-col overflow-hidden transition-colors"
    >
      <div
        className="relative aspect-[16/7] w-full overflow-hidden"
        style={
          leadCommander === undefined
            ? { background: identityBannerBackground(deck.colorIdentity) }
            : undefined
        }
      >
        {leadCommander !== undefined && (
          <>
            <CardImage
              decorative
              src={`/api/images/${encodeURIComponent(leadCommander.printingId)}/artCrop/front`}
              className="h-full w-full object-cover object-[center_22%]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/60 to-transparent"
            />
          </>
        )}
        <div className="absolute top-2 right-2 flex items-center gap-1">
          <button
            type="button"
            disabled={busy}
            aria-pressed={deck.pinned}
            aria-label={deck.pinned ? `Unpin ${deck.name}` : `Pin ${deck.name}`}
            title={deck.pinned ? "Unpin deck" : "Pin to top"}
            onClick={() => handlers.onTogglePin(deck)}
            className={`flex h-7 w-7 items-center justify-center rounded-full backdrop-blur-xs transition disabled:opacity-50 ${
              deck.pinned
                ? "bg-amber-500/90 text-white hover:bg-amber-500"
                : "bg-black/45 text-white/85 hover:bg-black/70"
            }`}
          >
            <span aria-hidden="true" className="text-xs leading-none">
              {deck.pinned ? "★" : "☆"}
            </span>
          </button>
          <DeckActionsMenu deck={deck} handlers={handlers} busy={busy} overArtwork />
        </div>
        {deck.targetBracket !== null && (
          <span
            title={`Target Bracket ${deck.targetBracket}`}
            className="absolute bottom-2 left-2 rounded bg-black/65 px-1.5 py-0.5 text-[11px] font-semibold text-white"
          >
            Bracket {deck.targetBracket}
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <Link
              href={`/decks/${deck.id}`}
              className="block truncate font-semibold hover:underline"
            >
              {deck.name}
            </Link>
            {deck.commanders.length > 0 && (
              <p className="text-muted truncate text-xs">
                {deck.commanders.map((commander) => commander.name).join(" & ")}
              </p>
            )}
          </div>
          <DeckColorPips colors={deck.colorIdentity} cards={deck.cards} />
        </div>

        <p className="text-muted text-xs">
          {FORMAT_LABELS[deck.format]} · {deck.cards} {deck.cards === 1 ? "card" : "cards"}
        </p>

        <div className="flex flex-wrap items-center gap-1.5">
          {deck.short > 0 ? (
            <span className={SHORT_BADGE}>short {deck.short}</span>
          ) : (
            <Badge tone="green" size="sm">
              all owned
            </Badge>
          )}
          {deck.origin?.kind === "draft" && (
            <Link
              href={`/drafts/${deck.origin.draftId}`}
              className={DRAFT_BADGE}
              title="Made by a draft: open the draft"
            >
              Draft
            </Link>
          )}
          {deck.visibility === "shared" && (
            <Badge tone="sky" size="sm" title="Every player can see this deck">
              Shared
            </Badge>
          )}
          {deck.usesRealCards && (
            <Badge
              tone="amber"
              size="sm"
              title="Cards you own for real count as owned in this deck"
            >
              real cards
            </Badge>
          )}
          {deck.archived && (
            <span className="bg-surface text-muted rounded px-1.5 py-0.5 text-[11px] font-medium">
              Archived
            </span>
          )}
        </div>

        {(folderName !== null || deck.tags.length > 0) && (
          <div className="flex flex-wrap items-center gap-1 pt-0.5">
            {folderName !== null && folderId !== null && (
              <button
                type="button"
                onClick={() => onSelectFolder(folderId)}
                className={FOLDER_CHIP}
              >
                {folderName}
              </button>
            )}
            {deck.tags.map((tag) => (
              <button
                key={tag}
                type="button"
                onClick={() => onSelectTag(tag)}
                className="bg-surface text-muted hover:text-foreground rounded-full px-2 py-0.5 text-[11px]"
              >
                #{tag}
              </button>
            ))}
          </div>
        )}

        <div className="text-muted mt-auto flex items-center justify-between pt-1 text-[11px]">
          <span>
            changed <LocalTime iso={deck.updatedAt} />
          </span>
          <Link href={`/decks/${deck.id}/print`} className="hover:text-foreground hover:underline">
            Proxies
          </Link>
        </div>
      </div>
    </Card>
  );
}
