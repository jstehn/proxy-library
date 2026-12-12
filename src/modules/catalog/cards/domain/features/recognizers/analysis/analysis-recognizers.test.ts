import { describe, expect, it } from "vitest";
import type { CardText } from "../../types";
import { classifyArtifactProfile } from "./artifact-profile";
import { classifyCardAdvantage } from "./card-advantage";
import { classifyCombatProfile } from "./combat-profile";
import { classifyRulesAnnotations } from "./rules-annotations";

function card(
  name: string,
  text: string,
  options: { typeLine?: string; keywords?: string[]; manaValue?: number } = {},
): CardText {
  return {
    oracleId: `oracle-${name.toLowerCase()}`,
    faces: [{ name, typeLine: options.typeLine ?? "Artifact", text }],
    producedMana: [],
    keywords: options.keywords ?? [],
    manaValue: options.manaValue ?? 2,
  };
}

describe("Phase 2 card-analysis recognizers", () => {
  it("classifies card advantage buckets accurately", () => {
    expect(
      classifyCardAdvantage(card("Trading Post", "{1}, {T}, Sacrifice an artifact: Draw a card.")),
    ).toEqual({ category: "true_draw", isRepeatable: true, weight: 1 });

    expect(
      classifyCardAdvantage(
        card("Dreamstone Hedron", "{T}: Add {C}{C}{C}. {3}, {T}, Sacrifice ~: Draw three cards."),
      ),
    ).toEqual({ category: "true_draw", isRepeatable: false, weight: 1 });

    expect(
      classifyCardAdvantage(
        card("Faithless Looting", "Draw two cards, then discard two cards.", {
          typeLine: "Sorcery",
        }),
      ),
    ).toEqual({ category: "filtering", isRepeatable: false, weight: 0 });

    expect(
      classifyCardAdvantage(
        card(
          "Rhystic Study",
          "Whenever an opponent casts a spell, you may draw a card unless that player pays {1}.",
          { typeLine: "Enchantment" },
        ),
      ),
    ).toEqual({ category: "may_draw", isRepeatable: true, weight: 0.5 });

    expect(
      classifyCardAdvantage(
        card(
          "Daretti, Scrap Savant",
          "+2: Discard up to two cards, then draw that many cards. -2: Sacrifice an artifact. If you do, return target artifact card from your graveyard to the battlefield.",
          { typeLine: "Legendary Planeswalker — Daretti" },
        ),
      ),
    ).toMatchObject({ category: "recursion" });
  });

  it("classifies combat evasion, haste, protection, and shroud anti-synergies", () => {
    expect(
      classifyCombatProfile(
        card("Lightning Greaves", "Equipped creature has haste and shroud. Equip {0}", {
          typeLine: "Artifact — Equipment",
        }),
      ),
    ).toEqual({
      evasion: [],
      grantsHaste: true,
      protection: ["shroud"],
      grantsShroud: true,
      isEquipment: true,
    });

    expect(
      classifyCombatProfile(
        card("Whispersilk Cloak", "Equipped creature can't be blocked and has shroud. Equip {2}", {
          typeLine: "Artifact — Equipment",
        }),
      ),
    ).toEqual({
      evasion: ["unblockable"],
      grantsHaste: false,
      protection: ["shroud"],
      grantsShroud: true,
      isEquipment: true,
    });

    expect(
      classifyCombatProfile(
        card(
          "Command Beacon",
          "{T}: Add {C}. {T}, Sacrifice Command Beacon: Put your commander into your hand from the command zone.",
          { typeLine: "Land" },
        ),
      ).protection,
    ).toEqual(["recast_rescue"]);
  });

  it("classifies rules-interaction annotations", () => {
    expect(
      classifyRulesAnnotations(
        card("Ruby Medallion", "Red spells you cast cost {1} less to cast."),
      ),
    ).toEqual(["spell_only_cost_reducer"]);

    expect(
      classifyRulesAnnotations(
        card(
          "Feldon of the Third Path",
          "{2}{R}, {T}: Create a token that's a copy of target creature card in your graveyard.",
          { typeLine: "Legendary Creature — Human Artificer" },
        ),
      ),
    ).toEqual(["token_copy_maker"]);

    expect(
      classifyRulesAnnotations(
        card(
          "Scrap Welder",
          "{T}, Sacrifice an artifact: Return target artifact card with mana value less than the sacrificed artifact's mana value from your graveyard to the battlefield.",
          { typeLine: "Creature — Goblin Artificer" },
        ),
      ),
    ).toEqual(["strictly_less_mv_target"]);

    expect(
      classifyRulesAnnotations(
        card(
          "Goblin Welder",
          "{T}: Choose target artifact a player controls and target artifact card in that player's graveyard.",
          { typeLine: "Creature — Goblin Artificer" },
        ),
      ),
    ).toEqual(["same_player_swap"]);

    expect(
      classifyRulesAnnotations(card("Scrapwork Mutt", "Unearth {1}{R}", { keywords: ["Unearth"] })),
    ).toEqual(["exile_after_recursion"]);

    expect(
      classifyRulesAnnotations(
        card("Lightning Greaves", "Equipped creature has haste and shroud. Equip {0}", {
          typeLine: "Artifact — Equipment",
        }),
      ),
    ).toEqual(["shroud_blocks_equip"]);
  });

  it("classifies artifact fodder, token makers, LTB value, MV/count scaling, and reveal-until", () => {
    expect(
      classifyArtifactProfile(
        card(
          "Ichor Wellspring",
          "When ~ enters the battlefield or is put into a graveyard from the battlefield, draw a card.",
          { typeLine: "Artifact", manaValue: 2 },
        ),
      ),
    ).toMatchObject({ isSacFodder: true, hasLtbValue: true });

    expect(
      classifyArtifactProfile(
        card(
          "Audacious Reshapers",
          "{T}, Sacrifice an artifact: Reveal cards from the top of your library until you reveal an artifact card.",
          { typeLine: "Creature — Dwarf Artificer", manaValue: 3 },
        ),
      ).revealUntilKind,
    ).toBe("artifact");

    expect(
      classifyArtifactProfile(
        card(
          "Reckless Fireweaver",
          "Whenever an artifact enters the battlefield under your control, Reckless Fireweaver deals 1 damage to each opponent.",
          { typeLine: "Creature — Human Artificer", manaValue: 2 },
        ),
      ),
    ).toMatchObject({ scalesWithCount: true, scalesWithManaValue: false });

    expect(
      classifyArtifactProfile(
        card(
          "Joven and Chandler",
          "Whenever an artifact is put into any graveyard from the battlefield, put X +1/+1 counters on Joven and Chandler, where X is that artifact's mana value.",
          { typeLine: "Legendary Creature — Human Rogue", manaValue: 5 },
        ),
      ),
    ).toMatchObject({ scalesWithManaValue: true, scalesWithCount: false });
  });
});
