import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  csvFields,
  gameDataUrl,
  httpSeventeenLandsGateway,
  totalsFromLines,
} from "./seventeen-lands-gateway";

// A few rows in the shape of a 17Lands game data dump (recorded columns, made-up games): card
// names with commas come quoted in the header, as in the real files.
const DUMP = [
  'expansion,event_type,won,deck_Shock,opening_hand_Shock,drawn_Shock,"opening_hand_Kozilek, the Great Distortion","drawn_Kozilek, the Great Distortion"',
  "FDN,PremierDraft,True,2,1,0,0,1",
  "FDN,PremierDraft,False,2,0,1,0,0",
  "FDN,PremierDraft,True,1,0,0,0,0",
  "",
].join("\n");

async function* linesOf(text: string) {
  yield* text.split("\n");
}

describe("csvFields", () => {
  it("splits plain lines and unquotes names with commas", () => {
    expect(csvFields("a,b,1")).toEqual(["a", "b", "1"]);
    expect(csvFields('won,"drawn_Kozilek, the Great Distortion"')).toEqual([
      "won",
      "drawn_Kozilek, the Great Distortion",
    ]);
  });
});

describe("totalsFromLines", () => {
  it("totals games in hand and wins per card", async () => {
    expect(await totalsFromLines(linesOf(DUMP))).toEqual([
      { name: "Shock", gamesInHand: 2, winsInHand: 1 },
      { name: "Kozilek, the Great Distortion", gamesInHand: 1, winsInHand: 1 },
    ]);
  });

  it("fails clearly when the file's shape has changed", async () => {
    await expect(totalsFromLines(linesOf("expansion,result\nFDN,1"))).rejects.toThrow(
      /changed shape: no `won` column/,
    );
  });
});

describe("httpSeventeenLandsGateway", () => {
  it("streams a gzipped dump from the public data URL", async () => {
    const requested: string[] = [];
    const gateway = httpSeventeenLandsGateway(async (url) => {
      requested.push(url);
      return new Response(gzipSync(DUMP));
    });
    const totals = await gateway.gameInHandTotals("FDN", "PremierDraft");
    expect(requested).toEqual([gameDataUrl("FDN", "PremierDraft")]);
    expect(totals?.map((card) => card.name)).toEqual(["Shock", "Kozilek, the Great Distortion"]);
  });

  it("answers null when 17Lands has no dump for that set and format", async () => {
    const gateway = httpSeventeenLandsGateway(async () => new Response("", { status: 404 }));
    expect(await gateway.gameInHandTotals("LEA", "PremierDraft")).toBeNull();
  });
});
