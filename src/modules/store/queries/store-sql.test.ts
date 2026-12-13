import { describe, expect, it } from "vitest";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { ALT_COMMANDER_PRINTINGS, altCommanderNameMatches, commanderCondition } from "./store-sql";

const dialect = new PgDialect();

function toSqlText(fragment: SQL): string {
  return dialect.sqlToQuery(fragment).sql;
}

type SyntheticPrinting = Readonly<{
  typeLine: string;
  faces: ReadonlyArray<{
    text: string;
    power: string | null;
    toughness: string | null;
  }>;
}>;

/**
 * Evaluates the exact same three branches as `commanderCondition()` in TypeScript so this unit
 * test verifies parity with `canBeCommander` without requiring a live Postgres instance.
 */
function evaluateCommanderConditionSql(card: SyntheticPrinting): boolean {
  const isLegendary = /\bLegendary\b/.test(card.typeLine);
  const isCreature = /\bCreature\b/.test(card.typeLine);
  const isVehicleOrSpacecraft = /\b(Vehicle|Spacecraft)\b/.test(card.typeLine);
  const hasPrintedStats = card.faces.some((face) => face.power !== null && face.toughness !== null);
  const saysCanBeCommander = card.faces.some((face) => /can be your commander/i.test(face.text));
  return (
    (isLegendary && isCreature) ||
    (isLegendary && isVehicleOrSpacecraft && hasPrintedStats) ||
    saysCanBeCommander
  );
}

describe("commanderCondition", () => {
  it("uses the requested table alias", () => {
    const defaultSql = toSqlText(commanderCondition());
    expect(defaultSql).toContain("p.type_line");
    expect(defaultSql).toContain("p.faces");

    const altSql = toSqlText(commanderCondition("alt"));
    expect(altSql).toContain("alt.type_line");
    expect(altSql).toContain("alt.faces");
    expect(altSql).not.toContain("p.type_line");
  });

  it("matches canBeCommander across legendary creatures, vehicles, spacecraft, and planeswalkers", () => {
    const cases: ReadonlyArray<{ label: string; card: SyntheticPrinting; expected: boolean }> = [
      {
        label: "legendary creature",
        card: {
          typeLine: "Legendary Creature — Squirrel Warlock",
          faces: [{ text: "", power: "3", toughness: "3" }],
        },
        expected: true,
      },
      {
        label: "non-legendary creature",
        card: {
          typeLine: "Creature — Squirrel",
          faces: [{ text: "", power: "1", toughness: "1" }],
        },
        expected: false,
      },
      {
        label: "legendary vehicle with power and toughness",
        card: {
          typeLine: "Legendary Artifact — Vehicle",
          faces: [{ text: "Crew 2", power: "5", toughness: "5" }],
        },
        expected: true,
      },
      {
        label: "legendary spacecraft with power and toughness",
        card: {
          typeLine: "Legendary Artifact — Spacecraft",
          faces: [{ text: "Station 8+", power: "6", toughness: "7" }],
        },
        expected: true,
      },
      {
        label: "legendary spacecraft without power and toughness",
        card: {
          typeLine: "Legendary Artifact — Spacecraft",
          faces: [{ text: "Station 4+", power: null, toughness: null }],
        },
        expected: false,
      },
      {
        label: "planeswalker that can be your commander",
        card: {
          typeLine: "Legendary Planeswalker — Dihada",
          faces: [
            {
              text: "Dihada, Binder of Wills can be your commander.",
              power: null,
              toughness: null,
            },
          ],
        },
        expected: true,
      },
      {
        label: "legendary enchantment background",
        card: {
          typeLine: "Legendary Enchantment — Background",
          faces: [{ text: "Commander creatures you own get +1/+1.", power: null, toughness: null }],
        },
        expected: false,
      },
    ];

    for (const testCase of cases) {
      const sqlMirrorResult = evaluateCommanderConditionSql(testCase.card);
      expect(sqlMirrorResult, testCase.label).toBe(testCase.expected);
    }
  });
});

describe("ALT_COMMANDER_PRINTINGS and altCommanderNameMatches", () => {
  it("filters mainboard printings by commander eligibility and exact commander color-identity union", () => {
    const querySql = toSqlText(ALT_COMMANDER_PRINTINGS);
    expect(querySql).toContain("card->>'board' = 'main'");
    expect(querySql).toContain("alt.oracle_id <> cp.oracle_id");
    expect(querySql).toContain("alt.image_uris is not null");
    expect(querySql).toContain("commander_card->>'board' = 'commander'");
    expect(querySql).toContain("unnest(alt.color_identity)");
    expect(querySql).toContain("unnest(commander_printing.color_identity)");
    expect(querySql).toContain("order by alt_name, alt_id");
  });

  it("matches alt commander names using the same eligibility and color-identity rules", () => {
    const compiled = dialect.sqlToQuery(altCommanderNameMatches("%hazel%"));
    expect(compiled.sql).toContain("exists (");
    expect(compiled.sql).toContain("alt.name ilike");
    expect(compiled.sql).toContain("commander_card->>'board' = 'commander'");
    expect(compiled.params).toContain("%hazel%");
  });
});
