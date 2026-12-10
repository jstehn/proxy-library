import type { CapturedError, ErrorSource } from "../domain/captured-error";
import type { ErrorStatus } from "../domain/error-status";
import type { Fingerprint } from "../domain/fingerprint";
import type { OperationKind, OperationOutcome } from "../domain/operation-outcome";

/** Where and for whom an error happened. Ids only: never input, bodies or SQL parameters. */
export type ErrorContext = Readonly<{
  source: ErrorSource;
  /** The operation: `action:buySingle`, `page:/decks/[id]`, `tool:edit_deck`, `job:sync`. */
  label: string;
  requestId: string | null;
  userId: string | null;
  /** A route pattern (`/decks/[id]`), never an address with its ids or tokens. */
  path: string | null;
}>;

/** One time an error happened, ready to store. */
export type ErrorOccurrence = Readonly<{
  fingerprint: Fingerprint;
  occurredAt: Date;
  captured: CapturedError;
  context: ErrorContext;
  build: string;
}>;

/** The part of a group the writer needs to decide what an occurrence does to it. */
export type StoredGroupStatus = Readonly<{ fingerprint: Fingerprint; status: ErrorStatus }>;

/** The diagnostics tables (design doc 78, §8). */
export interface ErrorGroupRepository {
  /** The group's status, locked until the transaction ends; null for a fingerprint not seen yet. */
  statusForUpdate(fingerprint: Fingerprint): Promise<StoredGroupStatus | null>;
  /**
   * Store the first occurrence of a new group, and the group. False, storing nothing, when another
   * process (the app or the worker) created the group first: add the occurrence to it instead.
   */
  createGroup(first: ErrorOccurrence, title: string): Promise<boolean>;
  /** Store another occurrence: count it, move `last_seen` and `last_build`, set the status. */
  addOccurrence(occurrence: ErrorOccurrence, status: ErrorStatus): Promise<void>;
  /** Change an existing group's status; false when there is no such group. */
  setStatus(fingerprint: Fingerprint, status: ErrorStatus): Promise<boolean>;
  /** Delete occurrences older than `before`, except each group's `keepLatest` newest. */
  pruneOccurrences(before: Date, keepLatest: number): Promise<number>;
}

/** One recorded operation, ready to insert into `operation_events`. */
export type OperationEventRecord = Readonly<{
  occurredAt: Date;
  requestId: string | null;
  userId: string | null;
  kind: OperationKind;
  label: string;
  outcome: OperationOutcome;
  wallMs: number;
  sqlCount: number;
  build: string;
}>;

export interface OperationEventRepository {
  insertBatch(events: readonly OperationEventRecord[]): Promise<void>;
  pruneBefore(before: Date): Promise<number>;
}

export type DiagnosticsServices = {
  errorGroups: ErrorGroupRepository;
  operationEvents?: OperationEventRepository;
};
