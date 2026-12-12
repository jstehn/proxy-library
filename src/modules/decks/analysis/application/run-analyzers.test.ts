import { describe, expect, it } from "vitest";
import { makeSaltLookup } from "@/modules/catalog";
import {
  inMemoryEdhrecSaltGateway,
  inMemorySaltCacheRepository,
} from "@/modules/catalog/outside/testing/fakes";
import { fixedClock } from "@/shared/kernel/testing";
import { HEURISTIC_NOTE } from "../domain/analyzer";
import { MAX_TABLE_NOTES_WORDS, type TableNotesAnalysis } from "../domain/table-notes-analyzer";
import { makeJovenChandlerFixture } from "../testing/joven-chandler-fixture";
import { makeDefaultAnalyzerRegistry, makeRunDeckAnalyzers } from "./run-analyzers";

describe("makeRunDeckAnalyzers on the Joven & Chandler fixture deck", () => {
  it("runs all 7 registered include analyzers with zero network and enforces heuristic disclaimers", async () => {
    const fixture = makeJovenChandlerFixture();
    const clock = fixedClock(new Date("2026-12-11T00:00:00Z"));
    const saltLookup = makeSaltLookup({
      cache: inMemorySaltCacheRepository([...fixture.saltByOracleId.values()], fixture.saltTop100),
      gateway: inMemoryEdhrecSaltGateway().gateway,
      clock,
    });
    const registry = makeDefaultAnalyzerRegistry();
    const run = makeRunDeckAnalyzers({ registry, saltLookup });

    const allNames = registry.names();
    expect(allNames).toEqual([
      "salt",
      "buylist",
      "mv_profile",
      "card_advantage",
      "combat",
      "table_notes",
      "rules_notes",
    ]);

    const result = await run({
      overview: fixture.overview,
      profile: fixture.profile,
      analyzers: allNames,
    });

    expect(result.errors).toEqual([]);
    for (const name of allNames) {
      const analyzer = registry.get(name);
      expect(result.sections[name]).toBeDefined();
      if (analyzer?.kind === "heuristic") {
        expect(result.sections[name].note).toBe(HEURISTIC_NOTE);
      } else {
        expect(result.sections[name].note).toBeUndefined();
      }
    }

    const tableNotes = result.sections.table_notes.data as TableNotesAnalysis;
    expect(tableNotes.wordCount).toBeLessThanOrEqual(MAX_TABLE_NOTES_WORDS);
  });
});
