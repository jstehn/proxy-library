// Primer and card-note freshness checks after saved deck edits (design doc 80 §4.3 #9).
import {
  extractPrimerSection,
  isPlayed,
  listPrimerSections,
  parseInline,
  type DeckPlan,
  type DeckView,
} from "@/modules/decks/core/client";

export type StalePrimerSection = Readonly<{
  section: string;
  cards: readonly string[];
  /** Only populated when `includePatches: true` (token rule). */
  suggestedPatch?: string;
}>;

export type ConflictingNoteTag = Readonly<{
  card: string;
  heading: string;
  conflictingTags: readonly string[];
}>;

export type DeckFreshnessReport = Readonly<{
  stalePrimer: readonly StalePrimerSection[];
  staleProfileCards: readonly string[];
  conflictingNoteTags: readonly ConflictingNoteTag[];
}>;

const CANONICAL_ROLE_KEYWORDS: Readonly<Record<string, string>> = {
  ramp: "ramp",
  mana: "ramp",
  draw: "draw",
  "card advantage": "draw",
  filtering: "filtering",
  removal: "removal",
  interaction: "removal",
  wipe: "wipe",
  "board wipe": "wipe",
  protection: "protection",
  recursion: "recursion",
  land: "land",
  lands: "land",
};

function canonicalRoleOf(label: string): string | null {
  const lower = label.trim().toLowerCase();
  if (lower in CANONICAL_ROLE_KEYWORDS) return CANONICAL_ROLE_KEYWORDS[lower];
  for (const [keyword, role] of Object.entries(CANONICAL_ROLE_KEYWORDS)) {
    if (lower.includes(keyword)) return role;
  }
  return null;
}

function extractBracketedCards(markdown: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  for (const line of markdown.split("\n")) {
    for (const run of parseInline(line)) {
      if (run.kind !== "card") continue;
      const key = run.name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        found.push(run.name);
      }
    }
  }
  return found;
}

function buildSuggestedPatch(sectionBody: string, staleCards: readonly string[]): string {
  let patched = sectionBody;
  for (const card of staleCards) {
    patched = patched.split(`[[${card}]]`).join(`~~${card}~~ (cut)`);
  }
  return patched;
}

/**
 * Check a deck's primer, profile, and card note tags for stale references or heading conflicts.
 * Returns null when everything is fresh (zero extra tokens on clean edits).
 */
export function checkDeckFreshness(
  view: DeckView,
  profile: DeckPlan | null,
  primer: string | null,
  options?: Readonly<{ includePatches?: boolean }>,
): DeckFreshnessReport | null {
  const includePatches = options?.includePatches === true;
  const playedNames = new Set(
    view.lines.filter((line) => isPlayed(line.board)).map((line) => line.name.trim().toLowerCase()),
  );

  // 1. Stale [[Card Name]] references in primer sections
  const stalePrimer: StalePrimerSection[] = [];
  const trimmedPrimer = (primer ?? "").trim();
  if (trimmedPrimer !== "") {
    const sections = listPrimerSections(trimmedPrimer);
    const targets = sections.length > 0 ? sections : ["(Intro)"];
    for (const heading of targets) {
      const body =
        sections.length > 0 ? (extractPrimerSection(trimmedPrimer, heading) ?? "") : trimmedPrimer;
      const stale = extractBracketedCards(body).filter(
        (name) => !playedNames.has(name.toLowerCase()),
      );
      if (stale.length > 0) {
        stalePrimer.push({
          section: heading,
          cards: stale,
          ...(includePatches ? { suggestedPatch: buildSuggestedPatch(body, stale) } : {}),
        });
      }
    }
  }

  // 2. Stale card names in profile (keyCards, costReducers)
  const staleProfileSet = new Set<string>();
  if (profile !== null) {
    for (const pin of profile.keyCards) {
      if (!playedNames.has(pin.cardName.trim().toLowerCase())) {
        staleProfileSet.add(pin.cardName);
      }
    }
    for (const reducer of profile.costReducers) {
      if (!playedNames.has(reducer.cardName.trim().toLowerCase())) {
        staleProfileSet.add(reducer.cardName);
      }
    }
  }
  const staleProfileCards = [...staleProfileSet];

  // 3. Card notes/tags conflicting with current heading
  const conflictingNoteTags: ConflictingNoteTag[] = [];
  for (const line of view.lines) {
    if (!isPlayed(line.board) || line.heading === null) continue;
    const headingRole = canonicalRoleOf(line.heading);
    if (headingRole === null) continue;
    const tags = line.tags ?? [];
    if (tags.length === 0) continue;

    const conflicting = tags.filter((tag) => {
      const tagRole = canonicalRoleOf(tag);
      return tagRole !== null && tagRole !== headingRole;
    });
    if (conflicting.length > 0) {
      conflictingNoteTags.push({
        card: line.name,
        heading: line.heading,
        conflictingTags: conflicting,
      });
    }
  }

  if (
    stalePrimer.length === 0 &&
    staleProfileCards.length === 0 &&
    conflictingNoteTags.length === 0
  ) {
    return null;
  }

  return {
    stalePrimer,
    staleProfileCards,
    conflictingNoteTags,
  };
}
