// Operation outcomes (design doc 78, §3 & §11): expected Result failures are `failed` with their
// `error.kind`, thrown errors are `defect`, and everything else is `ok`.

export const OPERATION_KINDS = ["page", "action", "tool", "mcp", "route", "job"] as const;
export type OperationKind = (typeof OPERATION_KINDS)[number];

export type OperationOutcome =
  | Readonly<{ kind: "ok" }>
  | Readonly<{ kind: "failed"; errorKind: string }>
  | Readonly<{ kind: "defect" }>;

/**
 * Classifies what a server action or tool returned: `{ ok: false, error: { kind } }` is an
 * expected failure; `{ ok: false, error: string }` is also recorded as `failed`; everything else
 * is `ok`. Never throws.
 */
export function classifyReturnedOutcome(returned: unknown): OperationOutcome {
  if (typeof returned !== "object" || returned === null) return { kind: "ok" };
  if (!("ok" in returned) || returned.ok !== false) return { kind: "ok" };
  const errorValue = "error" in returned ? returned.error : undefined;
  if (typeof errorValue === "object" && errorValue !== null && "kind" in errorValue) {
    const errorKind = errorValue.kind;
    if (typeof errorKind === "string" && errorKind.length > 0) {
      return { kind: "failed", errorKind: errorKind.slice(0, 80) };
    }
  }
  if (typeof errorValue === "string" && errorValue.length > 0) {
    return { kind: "failed", errorKind: "ActionError" };
  }
  return { kind: "failed", errorKind: "Failed" };
}
