import type { Metadata } from "next";
import { OPERATION_KINDS, type OperationKind } from "@/modules/diagnostics";
import { readPage } from "@/server/page-instance";
import { Badge } from "@/ui/badge";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { Select } from "@/ui/field";
import { Page } from "@/ui/page";
import { DiagnosticsTabs } from "../_components/diagnostics-tabs";

export const metadata: Metadata = { title: "Diagnostics — Outcomes" };

const PERIODS = [
  { key: "24h", label: "Last 24 hours", hours: 24 },
  { key: "7d", label: "Last 7 days", hours: 24 * 7 },
  { key: "30d", label: "Last 30 days", hours: 24 * 30 },
] as const;

const KINDS: readonly (OperationKind | "all")[] = ["all", ...OPERATION_KINDS];

function deltaLabel(current: number, previous: number): string | null {
  const difference = current - previous;
  if (difference === 0) return null;
  return difference > 0 ? `+${difference}` : String(difference);
}

export default async function OutcomesPage(props: PageProps<"/admin/diagnostics/outcomes">) {
  const { actor: admin, reads } = await readPage({ admin: true });
  const searchParams = await props.searchParams;
  const period = PERIODS.find((candidate) => candidate.key === searchParams.period) ?? PERIODS[0];
  const kind = KINDS.find((candidate) => candidate === searchParams.kind) ?? "all";

  const rows = await reads.diagnostics.outcomeSummary(admin, {
    sinceHours: period.hours,
    kind,
  });

  return (
    <Page width="6xl" spacing="wide">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Diagnostics</h1>
        <p className="text-muted text-sm">
          Outcomes per page, action, tool and job, sorted by defects and jumps in expected failures
          against the previous period.
        </p>
      </header>

      <DiagnosticsTabs active="outcomes" />

      <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-muted">Period</span>
          <Select name="period" defaultValue={period.key} controlSize="sm">
            {PERIODS.map((option) => (
              <option key={option.key} value={option.key}>
                {option.label}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Kind</span>
          <Select name="kind" defaultValue={kind} controlSize="sm">
            {KINDS.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </Select>
        </label>
        <button type="submit" className={buttonClass({ variant: "secondary", size: "sm" })}>
          Show
        </button>
      </form>

      {rows.length === 0 ? (
        <EmptyState>No operations recorded in this period yet.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[56rem] text-sm">
            <thead>
              <tr className="border-border-subtle border-b text-left">
                <th className="py-1.5 pr-3 font-medium">Operation</th>
                <th className="py-1.5 pr-3 text-right font-medium">Calls</th>
                <th className="py-1.5 pr-3 text-right font-medium">OK</th>
                <th className="py-1.5 pr-3 text-right font-medium">Defects</th>
                <th className="py-1.5 pr-3 font-medium">Expected failures</th>
                <th className="py-1.5 pr-3 text-right font-medium">p50</th>
                <th className="py-1.5 text-right font-medium">p95</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const okPct = row.calls > 0 ? Math.round((row.okCount / row.calls) * 100) : 100;
                const defectDelta = deltaLabel(row.defectCount, row.previousDefects);
                const failedDelta = deltaLabel(row.failedCount, row.previousFailed);
                return (
                  <tr
                    key={`${row.kind}:${row.label}`}
                    className="border-border-subtle border-b align-top"
                  >
                    <td className="py-2 pr-3">
                      <div className="flex items-center gap-2">
                        <Badge tone="sky" size="sm">
                          {row.kind}
                        </Badge>
                        <code className="text-xs break-all">{row.label}</code>
                      </div>
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.calls}</td>
                    <td className="py-2 pr-3 text-right tabular-nums">{okPct}%</td>
                    <td className="py-2 pr-3 text-right tabular-nums">
                      {row.defectCount > 0 ? (
                        <span className="text-danger-text font-medium">{row.defectCount}</span>
                      ) : (
                        <span className="text-muted">0</span>
                      )}
                      {defectDelta !== null && (
                        <span className="text-muted ml-1 text-xs">({defectDelta})</span>
                      )}
                    </td>
                    <td className="py-2 pr-3">
                      {row.errorKinds.length === 0 ? (
                        <span className="text-muted">—</span>
                      ) : (
                        <div className="flex flex-wrap gap-1.5">
                          {row.errorKinds.map((entry) => (
                            <Badge key={entry.errorKind} tone="amber" size="sm">
                              {entry.errorKind} {entry.count}×
                            </Badge>
                          ))}
                          {failedDelta !== null && (
                            <span className="text-muted text-xs">({failedDelta} vs prev)</span>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-2 pr-3 text-right tabular-nums">{row.p50Ms.toFixed(1)} ms</td>
                    <td className="py-2 text-right tabular-nums">{row.p95Ms.toFixed(1)} ms</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
