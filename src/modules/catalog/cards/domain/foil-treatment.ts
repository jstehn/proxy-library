import type { Finish, FoilTreatment } from "@/shared/mtg";

// Checked in priority order so specialty booster treatments win when a card carries multiple
// promo codes (e.g. ["boosterfun", "surgefoil"]).
const PROMO_TYPE_TREATMENTS: ReadonlyArray<
  readonly [string, Exclude<FoilTreatment, "none" | "standard" | "etched">]
> = [
  ["fracturefoil", "fracture"],
  ["galaxyfoil", "galaxy"],
  ["surgefoil", "surge"],
  ["halofoil", "halo"],
  ["confettifoil", "confetti"],
  ["raisedfoil", "raised"],
  ["textured", "textured"],
  ["doublerainbow", "rainbow"],
  ["rainbowfoil", "rainbow"],
  ["oilslick", "oilslick"],
  ["stepandcompleat", "stepandcompleat"],
  ["neonink", "neonink"],
];

/** Resolves the visual foil treatment from a card's finish and MTGJSON `promoTypes`. */
export function resolveFoilTreatment(finish: Finish, promoTypes: readonly string[]): FoilTreatment {
  if (finish === "nonfoil") return "none";

  for (const [code, treatment] of PROMO_TYPE_TREATMENTS) {
    if (promoTypes.includes(code)) return treatment;
  }

  if (finish === "etched") return "etched";
  return "standard";
}
