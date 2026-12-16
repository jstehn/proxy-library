// Bracket flags (design doc 31, section 3.1): what about a card matters to Wizards' Commander
// Brackets (updated December 14, 2026). Land denial and extra turns are read from the rules text;
// Permanent Fast Mana is Wizards' 12-card Game Changer subcategory; the full Game Changers list
// comes from Scryfall's printing flag (kept current by nightly sync). Heuristics: they explain an
// estimate, they never decide whether a deck is allowed. Moved from shared/card-search/brackets.ts.
import { plainText, type BracketFlag } from "@/shared/mtg";
import type { Recognizer } from "../types";

const rule = (source: string) => new RegExp(source, "i");

/**
 * Wizards' official "Permanent Fast Mana" Game Changers subcategory (December 14, 2026 update).
 * Banned in Bracket 3 (Clash), capped at 3 in Bracket 4 (High-Power), unlimited in Bracket 5.
 */
export const PERMANENT_FAST_MANA_CARDS = [
  "Ancient Tomb",
  "Chrome Mox",
  "Gaea's Cradle",
  "Gemstone Caverns",
  "Grim Monolith",
  "Lion's Eye Diamond",
  "Mana Vault",
  "Mishra's Workshop",
  "Mox Amber",
  "Mox Diamond",
  "Mox Opal",
  "Serra's Sanctum",
] as const;

const PERMANENT_FAST_MANA_SET: ReadonlySet<string> = new Set(
  PERMANENT_FAST_MANA_CARDS.map((name) => name.toLowerCase()),
);

/** One text rule: the flag and the patterns that find it (reminder text removed). */
type BracketTextRule = Readonly<{
  flag: Exclude<BracketFlag, "gameChanger" | "fastMana">;
  patterns: RegExp[];
}>;

const BRACKET_TEXT_RULES: readonly BracketTextRule[] = [
  {
    // Mass land denial, including Blood Moon and Back to Basics (design doc 31, decision 2).
    flag: "landDenial",
    patterns: [
      // Armageddon, Ravages of War, Ruination, Jokulhaups: "destroy all [artifacts, …] lands".
      rule(String.raw`\b(destroy|exile) all (?![^.]*\byou control\b)[^.]*\blands\b`),
      // Sunder: every land back to hand.
      rule(String.raw`\breturn all (nonbasic )?lands\b`),
      // Wildfire, Destructive Force: "each player sacrifices four lands".
      rule(String.raw`\beach player sacrifices [^.]*\blands\b`),
      // Global Ruin, Cataclysm-style: keep one of each, "sacrifices the rest".
      rule(String.raw`\bchooses from the lands they control\b[^.]*\bsacrifices the rest\b`),
      // Back to Basics, Hokori: lands stay tapped.
      rule(String.raw`\b(nonbasic )?lands don't untap\b`),
      // Winter Orb, Static Orb, Stasis: untapping is limited for everyone.
      rule(String.raw`\bplayers can't untap more than\b`),
      rule(String.raw`\bplayers skip their untap steps\b`),
      // Blood Moon, Magus of the Moon: nonbasic lands lose their abilities.
      rule(String.raw`\bnonbasic lands are (mountains|islands|swamps|forests|plains)\b`),
    ],
  },
  {
    // Time Warp, Nexus of Fate, Time Stretch. Not Stranglehold ("would begin an extra turn").
    flag: "extraTurn",
    patterns: [rule(String.raw`\btakes? (an|two|three|\w+) extra turns?\b`)],
  },
];

/** Permanent fast mana, land denial, and extra turns, in BRACKET_FLAGS order. */
export const bracketFlags: Recognizer<"bracketFlags"> = {
  id: "bracket-flags",
  field: "bracketFlags",
  recognize(card) {
    const flags: Exclude<BracketFlag, "gameChanger">[] = [];
    if (card.faces.some((face) => PERMANENT_FAST_MANA_SET.has(face.name.toLowerCase()))) {
      flags.push("fastMana");
    }
    const texts = card.faces.map((face) => plainText(face.text));
    for (const row of BRACKET_TEXT_RULES) {
      if (texts.some((text) => row.patterns.some((pattern) => pattern.test(text)))) {
        flags.push(row.flag);
      }
    }
    return flags;
  },
};
