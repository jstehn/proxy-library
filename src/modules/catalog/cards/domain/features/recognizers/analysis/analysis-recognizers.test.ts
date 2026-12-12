import { describe, expect, it } from "vitest";
import { classifyArtifactProfile } from "./artifact-profile";
import { classifyCombatProfile } from "./combat-profile";

function cardText(name: string, typeLine: string, text: string, manaValue = 2) {
  return {
    oracleId: `o-${name}`,
    faces: [{ name, typeLine, text }],
    producedMana: [],
    keywords: [],
    manaValue,
  };
}

describe("analysis recognizers (combat-profile & artifact-profile)", () => {
  it("excludes self-indestructible equipment, opponent-strip equipment, and token-only haste", () => {
    const pickAxe = classifyCombatProfile(
      cardText(
        "Diamond Pick-Axe",
        "Artifact — Equipment",
        'Indestructible\nEquipped creature gets +1/+1 and has "Whenever this creature attacks, create a Treasure token."\nEquip {2}',
        1,
      ),
    );
    expect(pickAxe.protection).toEqual([]);

    const shadowspear = classifyCombatProfile(
      cardText(
        "Shadowspear",
        "Legendary Artifact — Equipment",
        "Equipped creature gets +1/+1 and has trample and lifelink.\n{1}: Permanents your opponents control lose hexproof and indestructible until end of turn.\nEquip {2}",
        1,
      ),
    );
    expect(shadowspear.protection).toEqual([]);
    expect(shadowspear.evasion).toContain("trample");

    const feldon = classifyCombatProfile(
      cardText(
        "Feldon of the Third Path",
        "Legendary Creature — Human Artificer",
        "{2}{R}, {T}: Create a token that's a copy of target creature card in your graveyard, except it's an artifact in addition to its other types. It gains haste. Sacrifice it at the beginning of the next end step.",
        3,
      ),
    );
    expect(feldon.grantsHaste).toBe(false);
  });

  it("recognizes Commander's Plate, Deflecting Swat, and The Ozolith as protection", () => {
    const plate = classifyCombatProfile(
      cardText(
        "Commander's Plate",
        "Artifact — Equipment",
        "Equipped creature gets +3/+3 and has protection from each color that isn't in your commander's color identity.",
        1,
      ),
    );
    expect(plate.protection).toContain("protection_from");

    const swat = classifyCombatProfile(
      cardText(
        "Deflecting Swat",
        "Instant",
        "If you control a commander, you may cast this spell without paying its mana cost.\nYou may choose new targets for target spell or ability.",
        3,
      ),
    );
    expect(swat.protection).toContain("recast_rescue");

    const ozolith = classifyCombatProfile(
      cardText(
        "The Ozolith",
        "Legendary Artifact",
        "Whenever a creature you control leaves the battlefield, if it had counters on it, put those counters on The Ozolith.",
        1,
      ),
    );
    expect(ozolith.protection).toContain("recast_rescue");
  });

  it("recognizes named self-sacrificing and this-artifact fodder", () => {
    const mindStone = classifyArtifactProfile(
      cardText(
        "Mind Stone",
        "Artifact",
        "{T}: Add {C}.\n{1}, {T}, Sacrifice Mind Stone: Draw a card.",
        2,
      ),
    );
    expect(mindStone.isSacFodder).toBe(true);

    const sphere = classifyArtifactProfile(
      cardText(
        "Commander's Sphere",
        "Artifact",
        "{T}: Add one mana of any color in your commander's color identity.\nSacrifice this artifact: Draw a card.",
        3,
      ),
    );
    expect(sphere.isSacFodder).toBe(true);
  });
});
