import { describe, expect, it } from "vitest";
import { createAnalyzerRegistry, HEURISTIC_NOTE, type DeckAnalyzer } from "./analyzer";
import { makeJovenChandlerFixture } from "../testing/joven-chandler-fixture";

describe("createAnalyzerRegistry", () => {
  it("registers analyzers by name, enforces heuristic notes, and merges requirements", () => {
    const fixture = makeJovenChandlerFixture();
    const heuristicAnalyzer: DeckAnalyzer<"demo_heuristic", { count: number }> = {
      name: "demo_heuristic",
      kind: "heuristic",
      requires: { salt: true },
      analyze: (context) => ({ count: context.overview.view.lines.length }),
    };
    const factualAnalyzer: DeckAnalyzer<"demo_factual", { name: string }> = {
      name: "demo_factual",
      kind: "factual",
      requires: { combos: true },
      analyze: (context) => ({ name: context.overview.view.deck.name }),
    };

    const registry = createAnalyzerRegistry([heuristicAnalyzer, factualAnalyzer]);
    expect(registry.names()).toEqual(["demo_heuristic", "demo_factual"]);
    expect(registry.has("demo_heuristic")).toBe(true);
    expect(registry.has("missing")).toBe(false);
    expect(registry.requirementsFor(["demo_heuristic", "demo_factual"])).toEqual({
      salt: true,
      combos: true,
      features: false,
    });

    const output = registry.runSelected(["demo_heuristic", "demo_factual", "unknown"], {
      overview: fixture.overview,
      profile: fixture.profile,
    });

    expect(output.demo_heuristic).toEqual({
      note: HEURISTIC_NOTE,
      data: { count: fixture.overview.view.lines.length },
    });
    expect(output.demo_factual).toEqual({
      data: { name: "Joven & Chandler Artifacts" },
    });
    expect(output.unknown).toBeUndefined();
  });

  it("rejects duplicate analyzer names at registration time", () => {
    const first: DeckAnalyzer<"dup", number> = {
      name: "dup",
      kind: "factual",
      analyze: () => 1,
    };
    const second: DeckAnalyzer<"dup", number> = {
      name: "dup",
      kind: "heuristic",
      analyze: () => 2,
    };
    expect(() => createAnalyzerRegistry([first, second])).toThrow(/Duplicate DeckAnalyzer/);
  });
});
