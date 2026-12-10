import type { BasicLandSubtype, LandMechanics, Recognizer, UntappedFetchTarget } from "../types";

/**
 * Conditional tapped lands that cannot enter untapped on Turn 1 because they require other lands
 * already on the battlefield (checklands, tangolands, slowlands). Shocklands, bolt MDFCs,
 * fastlands ("two or fewer other lands"), and bondlands ("two or more opponents") stay T1-untapped.
 */
const T1_TAPPED_CONDITION =
  /enters(?: the battlefield)? tapped unless you control (?:an? (?:plains|island|swamp|mountain|forest)|two or more |three or more )/i;

/**
 * Repeatable painland patterns: a `{T}` mana ability that deals damage or costs life each tap,
 * or City of Brass's triggered damage when tapped. Shocklands / bolt MDFCs pay life once on ETB,
 * not per tap, so they do not match.
 */
const PAIN_TAP_ABILITY =
  /\{T\}[^:\n]*?(?:Pay \d+ life|you lose \d+ life)[^:\n]*?:\s*Add\b|\{T\}[^:\n]*:\s*Add\b[^\n]*?(?:deals \d+ damage to you|you lose \d+ life)/i;
const PAIN_BECOMES_TAPPED = /becomes tapped,\s*it deals \d+ damage to you/i;

/** An activated fetchland ability that puts the fetched land onto the battlefield untapped. */
const UNTAPPED_FETCH =
  /search your library for ([^.\n]*?)\bcard\b[^.\n]*?put it onto the battlefield(?! tapped)/i;

const BASIC_TYPE_PATTERNS: readonly (readonly [BasicLandSubtype, RegExp])[] = [
  ["Plains", /\bplains\b/i],
  ["Island", /\bisland\b/i],
  ["Swamp", /\bswamp\b/i],
  ["Mountain", /\bmountain\b/i],
  ["Forest", /\bforest\b/i],
];

function recognizeUntappedFetch(text: string): UntappedFetchTarget | null {
  const match = UNTAPPED_FETCH.exec(text);
  if (match === null) return null;
  const sought = match[1] ?? "";
  const types = BASIC_TYPE_PATTERNS.filter(([, pattern]) => pattern.test(sought)).map(
    ([type]) => type,
  );
  if (types.length > 0) return { kind: "types", types };
  if (/\bbasic land\b/i.test(sought)) return { kind: "basic" };
  return null;
}

export const landMechanics: Recognizer<"landMechanics"> = {
  id: "land-mechanics",
  field: "landMechanics",
  recognize(card): LandMechanics {
    const text = card.faces.map((face) => face.text).join("\n");
    return {
      repeatablePain: PAIN_TAP_ABILITY.test(text) || PAIN_BECOMES_TAPPED.test(text),
      tappedOnTurnOne: T1_TAPPED_CONDITION.test(text),
      untappedFetch: recognizeUntappedFetch(text),
    };
  },
};
