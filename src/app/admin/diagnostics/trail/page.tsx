import type { Metadata } from "next";
import Link from "next/link";
import { readPage } from "@/server/page-instance";
import { Badge, type BadgeTone } from "@/ui/badge";
import { EmptyState } from "@/ui/empty-state";
import { LocalTime } from "@/ui/local-time";
import { Page } from "@/ui/page";
import { DiagnosticsTabs } from "../_components/diagnostics-tabs";

export const metadata: Metadata = { title: "Diagnostics — Player Trail" };

const OUTCOME_TONES: Record<"ok" | "failed" | "defect", BadgeTone> = {
  ok: "green",
  failed: "amber",
  defect: "violet",
};

export default async function PlayerTrailPage(props: PageProps<"/admin/diagnostics/trail">) {
  const { actor: admin, reads } = await readPage({ admin: true });
  const searchParams = await props.searchParams;
  const userId = typeof searchParams.userId === "string" ? searchParams.userId.trim() : "";
  const rawBefore = typeof searchParams.before === "string" ? searchParams.before : undefined;
  const parsedBefore = rawBefore !== undefined ? new Date(rawBefore) : undefined;
  const before =
    parsedBefore !== undefined && !Number.isNaN(parsedBefore.getTime()) ? parsedBefore : undefined;

  const trail =
    userId.length > 0
      ? await reads.diagnostics.playerTrail(admin, { userId, before, limit: 20 })
      : null;

  return (
    <Page width="6xl" spacing="wide">
      <header className="flex flex-col gap-1">
        <Link href="/admin/diagnostics" className="text-muted text-sm hover:underline">
          ← Diagnostics
        </Link>
        <h1 className="text-2xl font-semibold">Player trail</h1>
        {trail !== null && (
          <p className="text-muted text-sm">
            {trail.playerName ?? trail.userId}
            {trail.username !== null && <> (@{trail.username})</>}
            {before !== undefined && (
              <>
                {" "}
                · up to <LocalTime iso={before.toISOString()} withTime />
              </>
            )}
          </p>
        )}
      </header>

      <DiagnosticsTabs active="errors" />

      {trail === null ? (
        <EmptyState>Pass a player id from an error occurrence or Admin → Players.</EmptyState>
      ) : trail.entries.length === 0 ? (
        <EmptyState>No recent operations recorded for this player.</EmptyState>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[48rem] text-sm">
            <thead>
              <tr className="border-border-subtle border-b text-left">
                <th className="py-1.5 pr-3 font-medium">Time</th>
                <th className="py-1.5 pr-3 font-medium">Kind</th>
                <th className="py-1.5 pr-3 font-medium">Operation</th>
                <th className="py-1.5 pr-3 font-medium">Outcome</th>
                <th className="py-1.5 pr-3 text-right font-medium">Wall</th>
                <th className="py-1.5 pr-3 text-right font-medium">SQL</th>
                <th className="py-1.5 font-medium">Build</th>
              </tr>
            </thead>
            <tbody>
              {trail.entries.map((entry) => (
                <tr key={entry.id} className="border-border-subtle border-b align-top">
                  <td className="text-muted py-1.5 pr-3 text-xs tabular-nums">
                    <LocalTime iso={entry.occurredAt.toISOString()} withTime />
                  </td>
                  <td className="py-1.5 pr-3">
                    <Badge tone="sky" size="sm">
                      {entry.kind}
                    </Badge>
                  </td>
                  <td className="py-1.5 pr-3">
                    <code className="text-xs break-all">{entry.label}</code>
                  </td>
                  <td className="py-1.5 pr-3">
                    <Badge tone={OUTCOME_TONES[entry.outcome]} size="sm">
                      {entry.errorKind ?? entry.outcome}
                    </Badge>
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">
                    {entry.wallMs.toFixed(1)} ms
                  </td>
                  <td className="py-1.5 pr-3 text-right tabular-nums">{entry.sqlCount}</td>
                  <td className="text-muted py-1.5 text-xs">
                    <code>{entry.build}</code>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Page>
  );
}
