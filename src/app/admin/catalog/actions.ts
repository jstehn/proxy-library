"use server";
import { z } from "zod";
import { SetCode, type SetSetEnabledError } from "@/modules/catalog";
import { assertNever } from "@/shared/kernel";
import { formAction } from "@/server/form-action-instance";
import { revalidateAdmin } from "../paths";

const SyncForm = z.object({ kind: z.enum(["prices", "full"]) });

export const requestSyncAction = formAction(
  SyncForm,
  async ({ actor: admin, capabilities }, form) => {
    const result = await capabilities.catalog.requestSync(admin, form.kind);
    revalidateAdmin("catalog");
    return result;
  },
  {
    admin: true,
    invalidInput: "Unknown kind of sync.",
    describeError: (error) =>
      error.kind === "Forbidden"
        ? "Only admins can start a sync."
        : "A sync is already queued or running.",
    successMessage: "Queued. The worker picks it up within 30 seconds (it must be running).",
  },
);

// It needs no form fields, so its schema is empty.
export const enableStandardSetsAction = formAction(
  z.object({}),
  async ({ actor: admin, capabilities }) => {
    const result = await capabilities.catalog.enableStandardSets(admin);
    revalidateAdmin("catalog");
    return result;
  },
  {
    admin: true,
    describeError: () => "Only admins can do that.",
    successMessage: (enabled) =>
      enabled.length === 0
        ? "Every current Standard set is already enabled."
        : `Enabled ${enabled.join(", ")}. A sync was queued.`,
  },
);

const SetForm = z.object({ code: z.string().min(1), enabled: z.enum(["true", "false"]) });

/** Enable/disable buttons in the sets list. Surfaces errors if toggling fails. */
export const setSetEnabledAction = formAction(
  SetForm,
  async ({ actor: admin, capabilities }, { code, enabled }) => {
    const result = await capabilities.catalog.setSetEnabled(admin, {
      code: SetCode.of(code),
      enabled: enabled === "true",
    });
    revalidateAdmin("catalog");
    return result;
  },
  {
    admin: true,
    invalidInput: "Missing set code.",
    describeError: setMessageFor,
    successMessage: "",
  },
);

function setMessageFor(error: SetSetEnabledError): string {
  switch (error.kind) {
    case "Forbidden":
      return "Only admins can enable or disable sets.";
    case "SetNotFound":
      return "That set no longer exists.";
    default:
      return assertNever(error);
  }
}
