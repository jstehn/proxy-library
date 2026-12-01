"use client";
import Link from "next/link";
import { useId, useRef } from "react";
import type { DeckSummary } from "@/modules/decks";

export type DeckQuickHandlers = Readonly<{
  onTogglePin: (deck: DeckSummary) => void;
  onMoveFolder: (deck: DeckSummary) => void;
  onEditTags: (deck: DeckSummary) => void;
  onDuplicate: (deck: DeckSummary) => void;
  onToggleArchive: (deck: DeckSummary) => void;
  onRequestDelete: (deck: DeckSummary) => void;
}>;

type DeckActionsMenuProps = Readonly<{
  deck: DeckSummary;
  handlers: DeckQuickHandlers;
  busy?: boolean;
  /** Surface style: translucent dark pill over artwork, or standard quiet button on list rows. */
  overArtwork?: boolean;
}>;

const ITEM_CLASS =
  "hover:bg-surface focus-visible:bg-surface flex w-full items-center gap-2 rounded-control px-2.5 py-1.5 text-left text-sm transition-colors";

export function DeckActionsMenu(props: DeckActionsMenuProps) {
  const { deck, handlers, busy = false, overArtwork = false } = props;
  const popoverId = useId();
  const popoverRef = useRef<HTMLDivElement>(null);

  function run(action: () => void) {
    popoverRef.current?.hidePopover();
    action();
  }

  const triggerClass = overArtwork
    ? "flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur-xs transition hover:bg-black/75 focus-visible:ring-2 focus-visible:ring-white disabled:opacity-50"
    : "text-muted hover:bg-surface hover:text-foreground flex h-7 w-7 items-center justify-center rounded-control transition disabled:opacity-50";

  return (
    <>
      <button
        type="button"
        popoverTarget={popoverId}
        disabled={busy}
        aria-label={`Actions for ${deck.name}`}
        title="More actions"
        className={triggerClass}
      >
        <span aria-hidden="true" className="text-base leading-none font-bold">
          ⋯
        </span>
      </button>
      <div
        id={popoverId}
        ref={popoverRef}
        popover="auto"
        className="deck-actions-popover border-line bg-background rounded-card w-48 border p-1 shadow-lg"
      >
        <div className="flex flex-col gap-0.5">
          <button
            type="button"
            className={ITEM_CLASS}
            onClick={() => run(() => handlers.onTogglePin(deck))}
          >
            {deck.pinned ? "Unpin deck" : "Pin to top"}
          </button>
          <button
            type="button"
            className={ITEM_CLASS}
            onClick={() => run(() => handlers.onMoveFolder(deck))}
          >
            Move to folder…
          </button>
          <button
            type="button"
            className={ITEM_CLASS}
            onClick={() => run(() => handlers.onEditTags(deck))}
          >
            Edit tags…
          </button>
          <Link
            href={`/decks/${deck.id}/print`}
            className={ITEM_CLASS}
            onClick={() => popoverRef.current?.hidePopover()}
          >
            Print proxies
          </Link>
          <button
            type="button"
            className={ITEM_CLASS}
            onClick={() => run(() => handlers.onDuplicate(deck))}
          >
            Duplicate deck
          </button>
          <button
            type="button"
            className={ITEM_CLASS}
            onClick={() => run(() => handlers.onToggleArchive(deck))}
          >
            {deck.archived ? "Unarchive" : "Archive"}
          </button>
          <hr className="border-border-subtle my-1" />
          <button
            type="button"
            className={`${ITEM_CLASS} text-danger-text hover:bg-danger-soft`}
            onClick={() => run(() => handlers.onRequestDelete(deck))}
          >
            Delete deck…
          </button>
        </div>
      </div>
    </>
  );
}
