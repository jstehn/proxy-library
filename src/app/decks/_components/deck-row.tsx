"use client";
import Link from "next/link";
import type { DeckSummary } from "@/modules/decks";
import { Badge } from "@/ui/badge";
import { LocalTime } from "@/ui/local-time";
import { CardImage } from "@/ui/mtg/card-image";
import { FORMAT_LABELS } from "../labels";
import { DeckActionsMenu, type DeckQuickHandlers } from "./deck-actions-menu";
import { DeckColorPips } from "./deck-card";

const SHORT_BADGE =
  "rounded bg-red-100 px-1.5 py-0.5 text-[11px] font-medium text-red-800 dark:bg-red-950 dark:text-red-200";
const DRAFT_BADGE =
  "rounded bg-violet-100 px-1.5 py-0.5 text-[11px] font-medium text-violet-800 dark:bg-violet-950 dark:text-violet-200";

type DeckRowProps = Readonly<{
  deck: DeckSummary;
  folderName: string | null;
  busy?: boolean;
  onSelectTag: (tag: string) => void;
  onSelectFolder: (folderId: number) => void;
  handlers: DeckQuickHandlers;
}>;

export function DeckRow(props: DeckRowProps) {
  const { deck, folderName, busy = false, onSelectTag, onSelectFolder, handlers } = props;
  const leadCommander = deck.commanders[0];
  const folderId = deck.folderId;

  return (
    <li className="hover:bg-surface/50 flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 transition-colors">
      <button
        type="button"
        disabled={busy}
        aria-pressed={deck.pinned}
        aria-label={deck.pinned ? `Unpin ${deck.name}` : `Pin ${deck.name}`}
        title={deck.pinned ? "Unpin deck" : "Pin to top"}
        onClick={() => handlers.onTogglePin(deck)}
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-sm transition disabled:opacity-50 ${
          deck.pinned ? "text-amber-500" : "text-muted hover:text-foreground"
        }`}
      >
        <span aria-hidden="true">{deck.pinned ? "★" : "☆"}</span>
      </button>

      {leadCommander !== undefined ? (
        <CardImage
          decorative
          src={`/api/images/${encodeURIComponent(leadCommander.printingId)}/artCrop/front`}
          className="h-9 w-12 shrink-0 rounded object-cover object-[center_22%]"
        />
      ) : (
        <div
          aria-hidden="true"
          className="bg-surface border-border-subtle h-9 w-12 shrink-0 rounded border"
        />
      )}

      <div className="min-w-44 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <Link href={`/decks/${deck.id}`} className="font-medium hover:underline">
            {deck.name}
          </Link>
          <DeckColorPips colors={deck.colorIdentity} cards={deck.cards} />
          {deck.targetBracket !== null && (
            <span className="bg-surface text-muted rounded px-1.5 py-0.5 text-[11px] font-medium">
              B{deck.targetBracket}
            </span>
          )}
        </div>
        <div className="text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
          <span>
            {FORMAT_LABELS[deck.format]} · {deck.cards} {deck.cards === 1 ? "card" : "cards"}
          </span>
          {deck.commanders.length > 0 && (
            <span className="truncate">
              · {deck.commanders.map((commander) => commander.name).join(" & ")}
            </span>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {folderName !== null && folderId !== null && (
          <button
            type="button"
            onClick={() => onSelectFolder(folderId)}
            className="border-line text-muted hover:text-foreground rounded-control border px-1.5 py-0.5 text-[11px]"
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
          <Badge tone="amber" size="sm" title="Cards you own for real count as owned in this deck">
            real cards
          </Badge>
        )}
        {deck.short > 0 ? (
          <span className={SHORT_BADGE}>short {deck.short}</span>
        ) : (
          <Badge tone="green" size="sm">
            all owned
          </Badge>
        )}
      </div>

      <span className="text-muted text-xs whitespace-nowrap">
        changed <LocalTime iso={deck.updatedAt} />
      </span>

      <DeckActionsMenu deck={deck} handlers={handlers} busy={busy} />
    </li>
  );
}
