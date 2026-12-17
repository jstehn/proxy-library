import type { UserId } from "@/shared/kernel";
import type { ActivityEvent } from "../domain/events";

/** Where events go: the activity table, in the caller's transaction (patterns.md 16). */
export interface EventRecorder {
  record(event: ActivityEvent, at: Date): Promise<void>;
  recordMany(events: readonly ActivityEvent[], at: Date): Promise<void>;
  /**
   * Deletes a player's events about their library: pulls, purchases and shared decks (not trades,
   * drafts or comments: those involve someone else).
   */
  forgetLibraryEvents(actorId: UserId): Promise<number>;
}

export type ActivityServices = { events: EventRecorder };
