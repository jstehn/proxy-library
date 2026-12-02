// An error group's status and how it moves (design doc 78, §7).
//
// | From     | Event                          | To                    |
// | -------- | ------------------------------ | --------------------- |
// | open     | admin resolves                 | resolved              |
// | open     | admin ignores (with a reason)  | ignored               |
// | resolved | happens in a later build       | open (it came back)   |
// | resolved | happens in the same build      | resolved (count only) |
// | ignored  | admin reopens                  | open                  |
import { err, ok, type Result } from "@/shared/kernel";

export type ErrorStatus =
  | Readonly<{ kind: "open" }>
  | Readonly<{ kind: "resolved"; inBuild: string }>
  | Readonly<{ kind: "ignored"; reason: string }>;

export type ErrorStatusKind = ErrorStatus["kind"];

/** What an admin asks for on the group's page. */
export type StatusChange =
  | Readonly<{ kind: "resolve" }>
  | Readonly<{ kind: "ignore"; reason: string }>
  | Readonly<{ kind: "reopen" }>;

export type StatusChangeError = Readonly<{ kind: "ReasonRequired" }>;

export type OccurrenceEffect = Readonly<{
  status: ErrorStatus;
  /** A resolved group happened again in a later build: a regression (invariant 6). */
  cameBack: boolean;
}>;

/**
 * The status after the group happens again in `build`. Builds are commits, so they have no order;
 * "later" means "not the build it was resolved in", since an occurrence always comes after the
 * resolve.
 */
export function statusAfterOccurrence(status: ErrorStatus, build: string): OccurrenceEffect {
  if (status.kind === "resolved" && status.inBuild !== build) {
    return { status: { kind: "open" }, cameBack: true };
  }
  return { status, cameBack: false };
}

/** The status an admin's change leads to. `build` is the build running now. */
export function applyStatusChange(
  change: StatusChange,
  build: string,
): Result<ErrorStatus, StatusChangeError> {
  switch (change.kind) {
    case "resolve":
      return ok({ kind: "resolved", inBuild: build });
    case "ignore": {
      const reason = change.reason.trim();
      if (reason.length === 0) return err({ kind: "ReasonRequired" });
      return ok({ kind: "ignored", reason: reason.slice(0, 200) });
    }
    case "reopen":
      return ok({ kind: "open" });
  }
}

/** A status from how it is stored: `status`, `status_build` and `status_reason`. */
export function statusFromColumns(row: {
  status: string;
  statusBuild: string | null;
  statusReason: string | null;
}): ErrorStatus {
  if (row.status === "resolved") return { kind: "resolved", inBuild: row.statusBuild ?? "" };
  if (row.status === "ignored") return { kind: "ignored", reason: row.statusReason ?? "" };
  return { kind: "open" };
}
