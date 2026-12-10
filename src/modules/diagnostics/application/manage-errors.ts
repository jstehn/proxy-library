// What an admin, and the worker's daily tidy-up, do to stored errors (design doc 78, §5).
import type { AdminActor } from "@/modules/accounts";
import { err, ok, type Clock, type Result, type UnitOfWork } from "@/shared/kernel";
import { applyStatusChange, type StatusChange } from "../domain/error-status";
import type { Fingerprint } from "../domain/fingerprint";
import type { DiagnosticsServices } from "./ports";

export type SetErrorStatusError =
  Readonly<{ kind: "NotFound" }> | Readonly<{ kind: "ReasonRequired" }>;

export type SetErrorStatusInput = Readonly<{ fingerprint: Fingerprint; change: StatusChange }>;

export type ManageErrorsDependencies = Readonly<{
  unitOfWork: UnitOfWork<DiagnosticsServices>;
  clock: Clock;
  /** The deployed commit: resolving records it, so a later build that fails again reopens. */
  build: string;
}>;

// Retention (invariant 7): occurrences for 30 days, but always each group's newest 20; groups stay.
const KEEP_DAYS = 30;
const KEEP_LATEST_PER_GROUP = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

export function makeManageErrors(dependencies: ManageErrorsDependencies) {
  const { unitOfWork, clock, build } = dependencies;

  /** Resolve, ignore (with a reason) or reopen a group. Admins only, which the type ensures. */
  async function setErrorStatus(
    _admin: AdminActor,
    input: SetErrorStatusInput,
  ): Promise<Result<void, SetErrorStatusError>> {
    const status = applyStatusChange(input.change, build);
    if (!status.ok) return status;
    return unitOfWork.run<void, SetErrorStatusError>(async ({ errorGroups }) => {
      const changed = await errorGroups.setStatus(input.fingerprint, status.value);
      return changed ? ok() : err({ kind: "NotFound" });
    });
  }

  /** Delete old occurrences and operation events; the worker runs this once a day. */
  async function pruneErrors(): Promise<number> {
    const before = new Date(clock.now().getTime() - KEEP_DAYS * DAY_MS);
    const result = await unitOfWork.run(async ({ errorGroups, operationEvents }) => {
      const occurrences = await errorGroups.pruneOccurrences(before, KEEP_LATEST_PER_GROUP);
      const operations =
        operationEvents === undefined ? 0 : await operationEvents.pruneBefore(before);
      return ok(occurrences + operations);
    });
    return result.ok ? result.value : 0;
  }

  return { setErrorStatus, pruneErrors };
}

export type ManageErrors = ReturnType<typeof makeManageErrors>;
