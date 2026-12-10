import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fingerprint, type ErrorOccurrenceRow } from "@/modules/diagnostics";
import { readPage } from "@/server/page-instance";
import { buttonClass } from "@/ui/button";
import { Card } from "@/ui/card";
import { Input } from "@/ui/field";
import { Alert } from "@/ui/form";
import { LocalTime } from "@/ui/local-time";
import { Page } from "@/ui/page";
import { setErrorStatusAction } from "../actions";
import { ago, SourceBadge, Sparkline, StatusBadge } from "../_components/error-parts";

export const metadata: Metadata = { title: "Error group" };

// One error group (design doc 78, §9): its newest stack with our own frames picked out, the
// cause chain, the occurrences, and resolve / ignore / reopen.

/** Our own code's frames stand out from Node's and the dependencies'. */
function isOwnFrame(line: string): boolean {
  return /[/\\](src|worker)[/\\]/.test(line) && !line.includes("node_modules");
}

function Stack(props: { stack: string }) {
  return (
    <pre className="bg-surface border-border-subtle overflow-x-auto rounded-md border p-3 text-xs leading-relaxed">
      {props.stack.split("\n").map((line, index) => (
        <span
          key={index}
          className={index === 0 || isOwnFrame(line) ? "block font-semibold" : "text-muted block"}
        >
          {line}
        </span>
      ))}
    </pre>
  );
}

function Causes(props: { occurrence: ErrorOccurrenceRow }) {
  const { causes, postgres } = props.occurrence;
  if (causes.length === 0 && postgres === null) return null;
  return (
    <ul className="text-sm">
      {postgres !== null && (
        <li>
          Postgres <code>{postgres.code}</code>
          {postgres.constraint !== null && (
            <>
              {" "}
              on constraint <code>{postgres.constraint}</code>
            </>
          )}
          {postgres.table !== null && (
            <>
              {" "}
              in <code>{postgres.table}</code>
            </>
          )}
        </li>
      )}
      {causes.map((cause, index) => (
        <li key={index}>
          caused by <code>{cause.name}</code>: {cause.message}
        </li>
      ))}
    </ul>
  );
}

function StatusForms(props: { fingerprint: string; status: "open" | "resolved" | "ignored" }) {
  const { fingerprint, status } = props;
  return (
    <div className="flex flex-wrap items-end gap-3">
      {status === "open" && (
        <form action={setErrorStatusAction}>
          <input type="hidden" name="fingerprint" value={fingerprint} />
          <input type="hidden" name="change" value="resolve" />
          <button type="submit" className={buttonClass({ size: "sm" })}>
            Mark resolved
          </button>
        </form>
      )}
      {status !== "open" && (
        <form action={setErrorStatusAction}>
          <input type="hidden" name="fingerprint" value={fingerprint} />
          <input type="hidden" name="change" value="reopen" />
          <button type="submit" className={buttonClass({ variant: "secondary", size: "sm" })}>
            Reopen
          </button>
        </form>
      )}
      {status !== "ignored" && (
        <form action={setErrorStatusAction} className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="fingerprint" value={fingerprint} />
          <input type="hidden" name="change" value="ignore" />
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-muted">Ignore because…</span>
            <Input
              name="reason"
              controlSize="sm"
              required
              maxLength={200}
              placeholder="a bot, a known outage"
            />
          </label>
          <button type="submit" className={buttonClass({ variant: "quiet", size: "sm" })}>
            Ignore
          </button>
        </form>
      )}
    </div>
  );
}

export default async function ErrorGroupPage(props: PageProps<"/admin/diagnostics/[fingerprint]">) {
  const { actor: admin, reads, capabilities } = await readPage({ admin: true });
  const { fingerprint } = await props.params;
  const detail = await reads.diagnostics.errorGroupDetail(admin, Fingerprint.of(fingerprint));
  if (detail === null) notFound();
  const searchParams = await props.searchParams;
  const message = typeof searchParams.message === "string" ? searchParams.message : null;
  const error = typeof searchParams.error === "string" ? searchParams.error : null;
  const { group, occurrences } = detail;
  const newest = occurrences[0];
  const now = capabilities.now();

  return (
    <Page width="6xl" spacing="wide">
      <header className="flex flex-col gap-2">
        <Link href="/admin/diagnostics" className="text-muted text-sm hover:underline">
          ← All errors
        </Link>
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={group.status} />
          <SourceBadge source={group.source} />
        </div>
        <h1 className="text-xl font-semibold break-all">{group.title}</h1>
        <div className="text-muted flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <Sparkline perDay={group.perDay} />
          <span className="tabular-nums">{group.count}× in all</span>
          <span className="tabular-nums">
            {group.playersAffected} {group.playersAffected === 1 ? "player" : "players"}
          </span>
          <span>
            first {ago(group.firstSeenAt, now)}, last {ago(group.lastSeenAt, now)}
          </span>
          <span>
            builds <code>{group.firstBuild}</code> → <code>{group.lastBuild}</code>
          </span>
        </div>
        {group.status.kind === "resolved" && (
          <p className="text-sm">
            Resolved in build <code>{group.status.inBuild}</code>.
          </p>
        )}
        {group.status.kind === "ignored" && (
          <p className="text-sm">Ignored: {group.status.reason}</p>
        )}
      </header>

      {message !== null && <Alert tone="success">{message}</Alert>}
      {error !== null && <Alert tone="error">{error}</Alert>}
      <StatusForms fingerprint={group.fingerprint} status={group.status.kind} />

      {newest !== undefined && (
        <section className="flex flex-col gap-2">
          <h2 className="font-medium">Newest stack</h2>
          <Causes occurrence={newest} />
          {newest.stack !== null ? (
            <Stack stack={newest.stack} />
          ) : (
            <p className="text-muted text-sm">This error had no stack.</p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="font-medium">Latest {occurrences.length} occurrences</h2>
        <Card divided>
          {occurrences.map((occurrence) => (
            <div key={occurrence.id} className="flex flex-col gap-0.5 px-3 py-2 text-sm">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-muted text-xs tabular-nums">
                  <LocalTime iso={occurrence.occurredAt.toISOString()} withTime />
                </span>
                <code className="text-xs break-all">{occurrence.label}</code>
              </div>
              <div className="text-muted flex flex-wrap gap-x-3 text-xs">
                <span>player {occurrence.userId ?? "none"}</span>
                {occurrence.userId !== null && (
                  <Link
                    href={`/admin/diagnostics/trail?userId=${encodeURIComponent(occurrence.userId)}&before=${encodeURIComponent(occurrence.occurredAt.toISOString())}`}
                    className="underline"
                  >
                    Show trail
                  </Link>
                )}
                {occurrence.digest !== null && <span>reference {occurrence.digest}</span>}
                {occurrence.requestId !== null && <span>request {occurrence.requestId}</span>}
                <span>
                  build <code>{occurrence.build}</code>
                </span>
              </div>
            </div>
          ))}
        </Card>
      </section>
    </Page>
  );
}
