import type { ErrorGroupRepository, ErrorOccurrence } from "../application/ports";
import type { ErrorStatus } from "../domain/error-status";
import type { Fingerprint } from "../domain/fingerprint";

type StoredGroup = { title: string; status: ErrorStatus; count: number; lastBuild: string };

/** Error groups kept in memory; `groups` and `occurrences` are for test assertions. */
export function inMemoryErrorGroups() {
  const groups = new Map<Fingerprint, StoredGroup>();
  const occurrences: ErrorOccurrence[] = [];
  const repository: ErrorGroupRepository = {
    async statusForUpdate(fingerprint) {
      const group = groups.get(fingerprint);
      return group === undefined ? null : { fingerprint, status: group.status };
    },
    async createGroup(first, title) {
      if (groups.has(first.fingerprint)) return false;
      groups.set(first.fingerprint, {
        title,
        status: { kind: "open" },
        count: 1,
        lastBuild: first.build,
      });
      occurrences.push(first);
      return true;
    },
    async addOccurrence(occurrence, status) {
      const group = groups.get(occurrence.fingerprint);
      if (group === undefined) throw new Error("addOccurrence: no such group");
      group.count += 1;
      group.status = status;
      group.lastBuild = occurrence.build;
      occurrences.push(occurrence);
    },
    async setStatus(fingerprint, status) {
      const group = groups.get(fingerprint);
      if (group === undefined) return false;
      group.status = status;
      return true;
    },
    async pruneOccurrences(before) {
      const kept = occurrences.filter((occurrence) => occurrence.occurredAt >= before);
      const removed = occurrences.length - kept.length;
      occurrences.splice(0, occurrences.length, ...kept);
      return removed;
    },
  };
  return { ...repository, groups, occurrences };
}
