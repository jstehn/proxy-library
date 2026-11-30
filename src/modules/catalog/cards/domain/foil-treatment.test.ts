import { describe, expect, it } from "vitest";
import { resolveFoilTreatment } from "./foil-treatment";

describe("resolveFoilTreatment", () => {
  it("returns none for nonfoil regardless of promoTypes", () => {
    expect(resolveFoilTreatment("nonfoil", [])).toBe("none");
    expect(resolveFoilTreatment("nonfoil", ["surgefoil", "galaxyfoil"])).toBe("none");
  });

  it("returns standard for foil with no matching promoTypes", () => {
    expect(resolveFoilTreatment("foil", [])).toBe("standard");
    expect(resolveFoilTreatment("foil", ["boosterfun", "universesbeyond"])).toBe("standard");
  });

  it("returns etched for etched finish when no specialty promoType overrides it", () => {
    expect(resolveFoilTreatment("etched", [])).toBe("etched");
    expect(resolveFoilTreatment("etched", ["boosterfun"])).toBe("etched");
  });

  it.each([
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
  ] as const)("maps %s to %s", (promoType, expected) => {
    expect(resolveFoilTreatment("foil", [promoType])).toBe(expected);
  });

  it("picks the higher-priority treatment when multiple promoTypes are present", () => {
    expect(resolveFoilTreatment("foil", ["boosterfun", "surgefoil"])).toBe("surge");
    expect(resolveFoilTreatment("foil", ["rainbowfoil", "fracturefoil"])).toBe("fracture");
    expect(resolveFoilTreatment("etched", ["galaxyfoil"])).toBe("galaxy");
  });
});
