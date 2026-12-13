"use client";
import { useActionState } from "react";
import type { FormState } from "@/server/form-action";
import { ConfirmButton } from "@/ui/confirm-button";
import { Alert, SubmitButton } from "@/ui/form";
import { createInviteAction, revokeInviteAction, type CreateInviteState } from "./actions";
import { Input } from "@/ui/field";

const initialState: CreateInviteState = { error: null, created: null };
const initialFormState: FormState = { message: null, tone: null };

type CreateInviteFormProps = { defaultDays: number; minDays: number; maxDays: number };

export function CreateInviteForm(props: CreateInviteFormProps) {
  const [state, formAction] = useActionState(createInviteAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <label className="flex items-center gap-2 text-sm">
        Valid for
        <Input
          name="validForDays"
          type="number"
          min={props.minDays}
          max={props.maxDays}
          defaultValue={props.defaultDays}
          controlSize="sm"
          className="w-20"
        />
        days
      </label>
      <div>
        <SubmitButton pendingText="Creating…">Create invite</SubmitButton>
      </div>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.created && (
        <Alert tone="success">
          New invite <code className="font-semibold">{state.created.code}</code>. Share this link:{" "}
          <code className="break-all">{state.created.link}</code>
        </Alert>
      )}
    </form>
  );
}

export function RevokeInviteForm(props: { code: string }) {
  const [state, formAction] = useActionState(revokeInviteAction, initialFormState);
  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="code" value={props.code} />
      <ConfirmButton
        variant="secondary"
        size="sm"
        question="Revoke this invite? Its code stops working."
        confirmLabel="Revoke"
      >
        Revoke
      </ConfirmButton>
      {state.message && <Alert tone={state.tone}>{state.message}</Alert>}
    </form>
  );
}
