"use server";
import { z } from "zod";
import { Fingerprint, type SetErrorStatusError, type StatusChange } from "@/modules/diagnostics";
import { assertNever } from "@/shared/kernel";
import { formRedirect } from "@/server/form-action-instance";
import { errorGroupPath, revalidateAdmin } from "../paths";

const StatusForm = z.object({
  fingerprint: z.string().min(1),
  change: z.enum(["resolve", "ignore", "reopen"]),
  reason: z.string().optional(),
});

function describeStatusError(error: SetErrorStatusError): string {
  switch (error.kind) {
    case "NotFound":
      return "That error group doesn't exist any more.";
    case "ReasonRequired":
      return "Say why this error can be ignored.";
    default:
      return assertNever(error);
  }
}

const DONE_MESSAGES = {
  resolve: "Resolved. If it happens again in a later build, it reopens.",
  ignore: "Ignored. It is still counted, but Grafana won't hear about it again.",
  reopen: "Reopened.",
} as const;

/** Resolve, ignore or reopen an error group (design doc 78, §7). */
export const setErrorStatusAction = formRedirect(
  StatusForm,
  async ({ actor: admin, capabilities }, form) => {
    const change: StatusChange =
      form.change === "ignore"
        ? { kind: "ignore", reason: form.reason ?? "" }
        : { kind: form.change };
    const fingerprint = Fingerprint.of(form.fingerprint);
    const result = await capabilities.diagnostics.setErrorStatus(admin, { fingerprint, change });
    revalidateAdmin("diagnostics");
    return result.ok
      ? errorGroupPath(fingerprint, "message", DONE_MESSAGES[form.change])
      : errorGroupPath(fingerprint, "error", describeStatusError(result.error));
  },
  { admin: true },
);
