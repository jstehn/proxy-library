import { describe, expect, it } from "vitest";
import { adjust, applyDraftChange, draftHref, proposeDraftFields, readDraft } from "./draft";

describe("trade drafts in the URL", () => {
  it("round-trips through a URL", () => {
    const draft = readDraft({
      with: "bob",
      give: "p1~foil~2,p2~nonfoil~1",
      giveMoney: "2.50",
      mine: "bolt",
    });
    const again = readDraft(
      Object.fromEntries(new URL(`http://x${draftHref(draft)}`).searchParams),
    );
    expect(again).toEqual(draft);
  });

  it("drops cards it can't read", () => {
    expect(readDraft({ give: "p1~shiny~2,p2~foil~0,p3~foil~3" }).give).toEqual([
      { printingId: "p3", finish: "foil", quantity: 3 },
    ]);
  });

  it("adds, removes and caps quantities", () => {
    const card = { printingId: "p1", finish: "nonfoil" as const };
    const one = adjust([], card, 1);
    expect(adjust(one, card, 1)).toEqual([{ ...card, quantity: 2 }]);
    expect(adjust(one, card, -1)).toEqual([]);
    expect(adjust([{ ...card, quantity: 99 }], card, 1)).toEqual([{ ...card, quantity: 99 }]);
  });

  it("applies card, money, and search transitions without mutating the previous draft", () => {
    const initial = readDraft({ with: "bob", replaces: "42" });
    const card = { printingId: "p1", finish: "foil" as const };

    const withGive = applyDraftChange(initial, {
      kind: "adjustCard",
      side: "give",
      card,
      delta: 1,
    });
    const withGet = applyDraftChange(withGive, { kind: "adjustCard", side: "get", card, delta: 1 });
    const withMoney = applyDraftChange(withGet, {
      kind: "setMoney",
      side: "give",
      amount: "12.50",
    });
    const withTheirsMoney = applyDraftChange(withMoney, {
      kind: "setMoney",
      side: "get",
      amount: "3.00",
    });
    const withSearch = applyDraftChange(withTheirsMoney, {
      kind: "setSearch",
      side: "theirs",
      query: "Plains",
    });

    expect(initial.give).toEqual([]);
    expect(withSearch.give).toEqual([{ ...card, quantity: 1 }]);
    expect(withSearch.get).toEqual([{ ...card, quantity: 1 }]);
    expect(withSearch.giveMoney).toBe("12.50");
    expect(withSearch.getMoney).toBe("3.00");
    expect(withSearch.theirs).toBe("Plains");
    expect(withSearch.replaces).toBe("42");

    const removed = applyDraftChange(withSearch, {
      kind: "adjustCard",
      side: "give",
      card,
      delta: -1,
    });
    expect(removed.give).toEqual([]);
  });

  it("builds propose form fields without transient search filters", () => {
    const draft = readDraft({
      with: "bob",
      give: "p1~nonfoil~2",
      get: "p2~foil~1",
      giveMoney: "5.00",
      replaces: "7",
      mine: "bolt",
      theirs: "plains",
    });
    const fields = Object.fromEntries(proposeDraftFields(draft));
    expect(fields).toEqual({
      with: "bob",
      give: "p1~nonfoil~2",
      get: "p2~foil~1",
      giveMoney: "5.00",
      replaces: "7",
    });
  });
});
