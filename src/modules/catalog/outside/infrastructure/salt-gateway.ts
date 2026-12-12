// HTTP gateways for EDHREC salt scores and Scryfall rulings (design doc 80, ADR 0007).
import { z } from "zod";
import { fetchJson, HttpError, type Fetch } from "@/shared/http";
import { err, ok, type Clock, type Result } from "@/shared/kernel";
import type { EdhrecSaltGateway, ScryfallRulingsGateway } from "../application/ports";
import { commanderSlug } from "../domain/edhrec";
import type { ScryfallRuling } from "../domain/outside-data";
import {
  clampSalt,
  saltTop100Threshold,
  type ExternalDataError,
  type SaltTop100Entry,
  type SaltTop100Snapshot,
} from "../domain/salt";

const EDHREC_CARD_JSON_BASE = "https://json.edhrec.com/pages/cards";
const EDHREC_TOP_SALT_URL = "https://json.edhrec.com/pages/top/salt.json";

const EdhrecCardSaltSchema = z.object({
  salt: z.number().optional(),
  container: z
    .object({
      json_dict: z
        .object({
          card: z
            .object({
              salt: z.number().optional(),
            })
            .optional(),
        })
        .optional(),
    })
    .optional(),
});

const EdhrecTopSaltViewSchema = z.object({
  name: z.string().min(1),
  sanitized: z.string().min(1).optional(),
  salt: z.number().optional(),
});

const EdhrecTopSaltResponseSchema = z.object({
  container: z.object({
    json_dict: z.object({
      cardlists: z
        .array(
          z.object({
            cardviews: z.array(EdhrecTopSaltViewSchema).optional().default([]),
          }),
        )
        .optional()
        .default([]),
    }),
  }),
});

const ScryfallRulingWireSchema = z.object({
  published_at: z.string(),
  source: z.string(),
  comment: z.string(),
});

const ScryfallRulingsResponseSchema = z.object({
  data: z.array(ScryfallRulingWireSchema),
});

/** Extract only the numeric `salt` field from a large EDHREC card JSON document. */
export function parseEdhrecCardSaltJson(raw: unknown): number | null {
  const parsed = EdhrecCardSaltSchema.parse(raw);
  const score = parsed.container?.json_dict?.card?.salt ?? parsed.salt ?? null;
  return clampSalt(score);
}

/** Parse EDHREC's Top 100 salt list into ranked entries and compute the threshold score. */
export function parseEdhrecTop100SaltJson(raw: unknown, fetchedAt: Date): SaltTop100Snapshot {
  const parsed = EdhrecTopSaltResponseSchema.parse(raw);
  const entries: SaltTop100Entry[] = [];
  for (const list of parsed.container.json_dict.cardlists) {
    for (const view of list.cardviews) {
      if (entries.length >= 100) break;
      const salt = clampSalt(view.salt);
      if (salt === null) continue;
      entries.push({
        rank: entries.length + 1,
        cardName: view.name,
        slug: view.sanitized ?? commanderSlug(view.name),
        oracleId: null,
        salt,
      });
    }
    if (entries.length >= 100) break;
  }
  return {
    threshold: saltTop100Threshold(entries),
    entries,
    fetchedAt,
  };
}

/** Parse Scryfall's `/cards/:id/rulings` JSON into domain `ScryfallRuling` items. */
export function parseScryfallRulingsJson(raw: unknown): readonly ScryfallRuling[] {
  const parsed = ScryfallRulingsResponseSchema.parse(raw);
  return parsed.data.map((entry) => ({
    publishedAt: entry.published_at,
    source: entry.source,
    comment: entry.comment,
  }));
}

function describeHttpFailure(error: unknown): string {
  if (error instanceof HttpError) return `HTTP ${error.status}`;
  if (error instanceof Error) return error.message;
  return String(error);
}

/** HTTP adapter for EDHREC per-card salt and Top 100 salt list. */
export function httpEdhrecSaltGateway(fetchFn: Fetch, clock: Clock): EdhrecSaltGateway {
  return {
    async cardSalt(
      slug: string,
      cardName: string,
    ): Promise<Result<number | null, ExternalDataError>> {
      const url = `${EDHREC_CARD_JSON_BASE}/${encodeURIComponent(slug)}.json`;
      try {
        const raw = await fetchJson(fetchFn, url);
        return ok(parseEdhrecCardSaltJson(raw));
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) return ok(null);
        return err({
          kind: "ExternalDataUnavailable",
          source: "EDHREC",
          subject: cardName,
          reason: describeHttpFailure(error),
        });
      }
    },

    async top100Salt(): Promise<Result<SaltTop100Snapshot, ExternalDataError>> {
      try {
        const raw = await fetchJson(fetchFn, EDHREC_TOP_SALT_URL);
        return ok(parseEdhrecTop100SaltJson(raw, clock.now()));
      } catch (error) {
        return err({
          kind: "ExternalDataUnavailable",
          source: "EDHREC",
          subject: "Top 100 Salt",
          reason: describeHttpFailure(error),
        });
      }
    },
  };
}

/** HTTP adapter for Scryfall card rulings. */
export function httpScryfallRulingsGateway(fetchFn: Fetch): ScryfallRulingsGateway {
  return {
    async rulingsForCard(
      scryfallId: string,
      cardName: string,
    ): Promise<Result<readonly ScryfallRuling[], ExternalDataError>> {
      const url = `https://api.scryfall.com/cards/${encodeURIComponent(scryfallId)}/rulings`;
      try {
        const raw = await fetchJson(fetchFn, url);
        return ok(parseScryfallRulingsJson(raw));
      } catch (error) {
        if (error instanceof HttpError && error.status === 404) return ok([]);
        return err({
          kind: "ExternalDataUnavailable",
          source: "Scryfall",
          subject: cardName,
          reason: describeHttpFailure(error),
        });
      }
    },
  };
}
