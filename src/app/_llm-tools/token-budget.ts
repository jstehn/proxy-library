// Token-budget utilities shared across all MCP tools (design doc 80 §3).

/** Attach `_size` metadata only when a response exceeds this byte threshold. */
export const SIZE_REPORT_THRESHOLD_BYTES = 2_048;

export const TEXT_UNCHANGED_MARKER = "(text unchanged)";

export type SizeReport = Readonly<{
  bytes: number;
  approxTokens: number;
}>;

/** Measure UTF-8 JSON bytes and approximate token count (ceil(bytes / 4)). */
export function estimateTokens(value: unknown): SizeReport {
  const bytes = Buffer.byteLength(JSON.stringify(value), "utf8");
  return { bytes, approxTokens: Math.ceil(bytes / 4) };
}

/** Attach `_size: { bytes, approxTokens }` to large plain-object responses (> 2 KB). */
export function attachSizeReport<T>(value: T): T {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return value;
  }
  const size = estimateTokens(value);
  if (size.bytes <= SIZE_REPORT_THRESHOLD_BYTES) {
    return value;
  }
  return { ...(value as Record<string, unknown>), _size: size } as T;
}

/** Build a case-insensitive lookup set of card names already seen in the session. */
export function makeKnownCardSet(knownCards: readonly string[] | undefined): ReadonlySet<string> {
  if (!knownCards || knownCards.length === 0) return new Set();
  return new Set(knownCards.map((name) => name.trim().toLowerCase()).filter(Boolean));
}

/** Skip resending oracle text when the caller already has this card in `knownCards`. */
export function dedupeCardText(
  cardName: string,
  text: string | null | undefined,
  knownCards: ReadonlySet<string>,
): string | undefined {
  if (text === null || text === undefined || text === "") return undefined;
  if (knownCards.has(cardName.trim().toLowerCase())) return TEXT_UNCHANGED_MARKER;
  return text;
}

const FIELD_ALIASES: Readonly<Record<string, readonly string[]>> = {
  mv: ["manaValue"],
  manaValue: ["mv"],
  price: ["priceCents", "cheapestPriceCents"],
  priceCents: ["cheapestPriceCents", "price"],
  cost: ["manaCost"],
  manaCost: ["cost"],
  type: ["typeLine"],
  typeLine: ["type"],
};

/** Project a record down to only the requested `fields` (preserving order, omitting undefined). */
export function projectFields(
  record: Readonly<Record<string, unknown>>,
  fields: readonly string[] | undefined,
): Record<string, unknown> {
  if (!fields || fields.length === 0) return { ...record };
  const projected: Record<string, unknown> = {};
  for (const field of fields) {
    if (field in record && record[field] !== undefined && record[field] !== null) {
      projected[field] = record[field];
      continue;
    }
    const aliases = FIELD_ALIASES[field];
    if (aliases !== undefined) {
      for (const alias of aliases) {
        if (alias in record && record[alias] !== undefined && record[alias] !== null) {
          projected[field] = record[alias];
          break;
        }
      }
    }
  }
  return projected;
}
