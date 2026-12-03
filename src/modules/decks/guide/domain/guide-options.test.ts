import { describe, expect, it } from "vitest";
import {
  DEFAULT_GUIDE_OPTIONS,
  guideFormatFrom,
  guideOptionsFrom,
  guideQueryString,
  safeGuideFileName,
} from "./guide-options";

describe("guideOptionsFrom", () => {
  it("uses sensible defaults when no parameters are provided", () => {
    expect(guideOptionsFrom({})).toEqual(DEFAULT_GUIDE_OPTIONS);
    expect(guideOptionsFrom(new URLSearchParams())).toEqual({
      grouping: "headings",
      includeCardNotes: true,
      includeOracleText: false,
      includePlan: true,
      includePrimer: true,
      includeCombos: true,
      includeStats: true,
      includeTokens: true,
      includeAvoid: false,
      includeSideboard: true,
      includeMaybeboard: false,
      includeToc: true,
      paper: "letter",
    });
  });

  it("parses URLSearchParams overrides and ignores invalid values", () => {
    const parameters = new URLSearchParams(
      "grouping=role&notes=0&oracle=1&avoid=1&maybeboard=true&paper=a4&toc=false",
    );
    expect(guideOptionsFrom(parameters)).toEqual({
      ...DEFAULT_GUIDE_OPTIONS,
      grouping: "role",
      includeCardNotes: false,
      includeOracleText: true,
      includeAvoid: true,
      includeMaybeboard: true,
      includeToc: false,
      paper: "a4",
    });

    const invalid = new URLSearchParams("grouping=bogus&paper=tabloid&notes=maybe");
    expect(guideOptionsFrom(invalid)).toEqual(DEFAULT_GUIDE_OPTIONS);
  });

  it("round-trips non-default options through guideQueryString", () => {
    const custom = {
      ...DEFAULT_GUIDE_OPTIONS,
      grouping: "type" as const,
      includeCardNotes: false,
      includeAvoid: true,
      paper: "a4" as const,
    };
    const query = guideQueryString(custom, "pdf");
    const parsedParams = new URLSearchParams(query);
    expect(guideFormatFrom(parsedParams)).toBe("pdf");
    expect(guideOptionsFrom(parsedParams)).toEqual(custom);
  });

  it("produces clean, safe download filenames", () => {
    expect(safeGuideFileName("Atraxa, Praetors' Voice!", "pdf")).toBe(
      "atraxa-praetors-voice-guide.pdf",
    );
    expect(safeGuideFileName("   ///   ", "html")).toBe("deck-guide.html");
  });
});
