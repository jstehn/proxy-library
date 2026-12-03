import { isLand, mainType, TYPE_ORDER, type DeckLine } from "@/modules/decks/core/client";
import { assertNever } from "@/shared/kernel";
import { TAGS, type Tag } from "@/shared/mtg";
import type { GuideGrouping } from "./guide-options";

// Groups deck list lines for a Deck Guide (design doc 79). Pure.

export const GUIDE_ROLE_LABELS: Readonly<Record<Tag, string>> = {
  ramp: "Ramp",
  draw: "Card draw",
  removal: "Removal",
  wipe: "Board wipes",
  counter: "Counterspells",
  tutor: "Tutors",
  protection: "Protection",
};

export type RawDeckGroup = Readonly<{
  title: string;
  lines: readonly DeckLine[];
}>;

export function sortedByCost(lines: readonly DeckLine[]): DeckLine[] {
  return [...lines].sort(
    (first, second) => first.manaValue - second.manaValue || first.name.localeCompare(second.name),
  );
}

function pluralType(type: string): string {
  if (type === "Other") return "Other";
  return type === "Sorcery" ? "Sorceries" : `${type}s`;
}

function typeGroups(main: readonly DeckLine[]): RawDeckGroup[] {
  const byType = new Map<string, DeckLine[]>();
  for (const line of main) {
    const type = mainType(line.typeLine);
    byType.set(type, [...(byType.get(type) ?? []), line]);
  }
  return [...TYPE_ORDER, "Other"]
    .filter((type) => byType.has(type))
    .map((type) => ({
      title: pluralType(type),
      lines: sortedByCost(byType.get(type) ?? []),
    }));
}

/** Groups main-deck lines by assigned headings (with type fallback), card type, or role. */
export function groupMainLines(
  main: readonly DeckLine[],
  grouping: GuideGrouping,
  headings: readonly string[],
): RawDeckGroup[] {
  switch (grouping) {
    case "headings": {
      const headed: RawDeckGroup[] = headings
        .map((heading) => ({
          title: heading,
          lines: sortedByCost(main.filter((line) => line.heading === heading)),
        }))
        .filter((group) => group.lines.length > 0);
      const rest = main.filter((line) => line.heading === null || !headings.includes(line.heading));
      return [...headed, ...typeGroups(rest)];
    }
    case "type":
      return typeGroups(main);
    case "role": {
      const buckets: RawDeckGroup[] = [];
      for (const tag of TAGS) {
        const tagged = main.filter((line) => line.roles.includes(tag));
        if (tagged.length > 0) {
          buckets.push({ title: GUIDE_ROLE_LABELS[tag], lines: sortedByCost(tagged) });
        }
      }
      const untagged = main.filter((line) => line.roles.length === 0);
      const untaggedSpells = untagged.filter((line) => !isLand(line.typeLine));
      const untaggedLands = untagged.filter((line) => isLand(line.typeLine));
      if (untaggedSpells.length > 0) {
        buckets.push({ title: "Other", lines: sortedByCost(untaggedSpells) });
      }
      if (untaggedLands.length > 0) {
        buckets.push({ title: "Lands", lines: sortedByCost(untaggedLands) });
      }
      return buckets;
    }
    default:
      return assertNever(grouping);
  }
}
