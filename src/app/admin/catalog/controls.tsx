"use client";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState } from "react";
import type { AdminSetRow } from "@/modules/catalog";
import { Alert, SubmitButton } from "@/ui/form";
import { enableStandardSetsAction, requestSyncAction, setSetEnabledAction } from "./actions";
import type { FormState } from "@/server/form-action";
import { Card } from "@/ui/card";
import { Input } from "@/ui/field";
import { Button } from "@/ui/button";

const initialState: FormState = { message: null, tone: null };

export function SyncButtons() {
  const [state, formAction] = useActionState(requestSyncAction, initialState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="kind" value="prices" size="lg">
          Sync prices now
        </Button>
        <Button type="submit" name="kind" value="full" variant="secondary" size="lg">
          Full sync now
        </Button>
      </div>
      {state.message && <Alert tone={state.tone}>{state.message}</Alert>}
    </form>
  );
}

export function EnableStandardButton() {
  const [state, formAction] = useActionState(enableStandardSetsAction, initialState);
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <div>
        <SubmitButton tone="secondary" pendingText="Enabling…">
          Enable current Standard sets
        </SubmitButton>
      </div>
      {state.message && <Alert tone={state.tone}>{state.message}</Alert>}
    </form>
  );
}

/** While a sync is queued or running, reload the page's data every 5 seconds. */
export function RefreshWhileSyncing(props: { isSyncing: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!props.isSyncing) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [props.isSyncing, router]);
  return null;
}

/** Every known set, filterable, with an enable/disable switch each. */
export function SetsTable(props: { sets: AdminSetRow[] }) {
  const [filter, setFilter] = useState("");
  const [enabledOnly, setEnabledOnly] = useState(false);
  const query = filter.trim().toLowerCase();
  const shown = props.sets.filter(
    (set) =>
      (!enabledOnly || set.isEnabled) &&
      (query === "" || set.name.toLowerCase().includes(query) || set.code.toLowerCase() === query),
  );

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        <Input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter by name or code"
          aria-label="Filter sets"
          controlSize="lg"
          className="w-64"
        />
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={enabledOnly}
            onChange={(event) => setEnabledOnly(event.target.checked)}
          />
          Enabled only
        </label>
        <span className="text-muted">{shown.length} sets</span>
      </div>
      <Card as="ul" divided className="text-sm">
        {shown.map((set) => (
          <li key={set.code} className="flex flex-wrap items-center gap-3 px-3 py-2">
            <span className="w-14 font-mono text-xs">{set.code}</span>
            <span className="min-w-48 flex-1">{set.name}</span>
            <span className="text-muted w-24">{set.releaseDate}</span>
            <span className="text-muted w-28">{set.type}</span>
            <span className="flex w-40 gap-1 text-xs">
              {set.isStandard && <Tag>Standard</Tag>}
              {set.isSupporting && <Tag>supporting</Tag>}
              {set.printingCount > 0 && <Tag>{set.printingCount} cards</Tag>}
            </span>
            <SetToggleForm code={set.code} isEnabled={set.isEnabled} />
          </li>
        ))}
      </Card>
    </div>
  );
}

function SetToggleForm(props: { code: string; isEnabled: boolean }) {
  const [state, formAction] = useActionState(setSetEnabledAction, initialState);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="code" value={props.code} />
      <input type="hidden" name="enabled" value={props.isEnabled ? "false" : "true"} />
      <SubmitButton tone={props.isEnabled ? "primary" : "secondary"} pendingText="…">
        {props.isEnabled ? "Enabled" : "Enable"}
      </SubmitButton>
      {state.tone === "error" && state.message && <Alert tone="error">{state.message}</Alert>}
    </form>
  );
}

function Tag(props: { children: React.ReactNode }) {
  return <span className="bg-surface-raised rounded px-1.5 py-0.5">{props.children}</span>;
}
