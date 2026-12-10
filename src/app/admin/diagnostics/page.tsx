import type { Metadata } from "next";
import Link from "next/link";
import type { ErrorGroupFilter } from "@/modules/diagnostics";
import { readPage } from "@/server/page-instance";
import { buttonClass } from "@/ui/button";
import { EmptyState } from "@/ui/empty-state";
import { Select } from "@/ui/field";
import { Page } from "@/ui/page";
import { ago, SourceBadge, Sparkline, StatusBadge } from "./_components/error-parts";
import { DiagnosticsTabs } from "./_components/diagnostics-tabs";

export const metadata: Metadata = { title: "Diagnostics" };

// Admin → Diagnostics → Errors (design doc 78, §9): every server and worker error, grouped by where
// it was thrown, open ones first.

const STATUSES = ["open", "resolved", "ignored", "all"] as const;
const SOURCES = ["all", "server", "worker", "browser"] as const;

function oneOf<Option extends string>(
  options: readonly Option[],
  value: string | string[] | undefined,
): Option {
  return options.find((option) => option === value) ?? options[0];
}

export default async function DiagnosticsPage(props: PageProps<"/admin/diagnostics">) {
  const { actor: admin, reads, capabilities } = await readPage({ admin: true });
  const searchParams = await props.searchParams;
  const build = capabilities.site.build;
  const onlyNew = searchParams.new === "1";
  const filter: ErrorGroupFilter = {
    status: oneOf(STATUSES, searchParams.status),
    source: oneOf(SOURCES, searchParams.source),
    ...(onlyNew ? { firstBuild: build } : {}),
  };
  const groups = await reads.diagnostics.errorGroupList(admin, filter);
  const now = capabilities.now();

  return (
    <Page width="6xl" spacing="wide">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">Diagnostics</h1>
        <p className="text-muted text-sm">
          Every error the server and worker threw, grouped by where it was thrown. Resolving one
          reopens it if it happens again in a later build. Running build <code>{build}</code>.
        </p>
      </header>

      <DiagnosticsTabs active="errors" />

      <form method="get" className="flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-muted">Status</span>
          <Select name="status" defaultValue={filter.status} controlSize="sm">
            {STATUSES.map((status) => (
              <option key={status} value={status}>
                {status}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-muted">Source</span>
          <Select name="source" defaultValue={filter.source} controlSize="sm">
            {SOURCES.map((source) => (
              <option key={source} value={source}>
                {source}
              </option>
            ))}
          </Select>
        </label>
        <label className="flex items-center gap-2 py-1">
          <input type="checkbox" name="new" value="1" defaultChecked={onlyNew} />
          New in this build
        </label>
        <button type="submit" className={buttonClass({ variant: "secondary", size: "sm" })}>
          Show
        </button>
      </form>

      {groups.length === 0 ? (
        <EmptyState>No errors match. That&apos;s good news.</EmptyState>
      ) : (
        <ul className="divide-border-subtle border-border-subtle divide-y border-y">
          {groups.map((group) => (
            <li key={group.fingerprint} className="flex flex-col gap-1.5 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge status={group.status} />
                <SourceBadge source={group.source} />
                <Link
                  href={`/admin/diagnostics/${group.fingerprint}`}
                  className="font-medium break-all hover:underline"
                >
                  {group.title}
                </Link>
              </div>
              <div className="text-muted flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                <Sparkline perDay={group.perDay} />
                <span className="tabular-nums">{group.count}× in all</span>
                <span className="tabular-nums">
                  {group.playersAffected} {group.playersAffected === 1 ? "player" : "players"}
                </span>
                <span>last {ago(group.lastSeenAt, now)}</span>
                <span>
                  builds <code>{group.firstBuild}</code>
                  {group.lastBuild !== group.firstBuild && (
                    <>
                      {" "}
                      → <code>{group.lastBuild}</code>
                    </>
                  )}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}
