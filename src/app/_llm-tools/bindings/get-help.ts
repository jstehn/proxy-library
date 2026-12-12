import { z } from "zod";
import { ok } from "@/shared/kernel";
import { defineBinding } from "../binding";
import { cookbookText } from "../cookbook";

const HELP_TOPICS: Readonly<Record<string, string>> = {
  workflow: [
    "1. Call get_deck (pass ifNoneMatch: fingerprint to skip unchanged decks; pass includeText: true only once, then use knownCards).",
    "2. Opt-in analysis via get_deck include: ['facts','signals','mana_plan','salt','buylist','mv_profile','card_advantage','combat','table_notes','rules_notes'].",
    "3. Research via edhrec_lookup (commander, deckId, or similarTo), find_combos, rules_lookup (single or batch queries), reddit_research, youtube_research.",
    "4. Search via search_cards (mode: 'syntax' | 'semantic' | 'signals' | 'function' with presetFunction: discard_loot_engine | artifact_ltb_value | mv_scaling_payoff | treasure_fodder_maker | evasion | haste) and get_cards (batch up to 100, with optional fields).",
    "5. Simulate via draw_sample (named groups + combined AND conditions like 'engine and discard outlet by turn 4').",
    "6. Mutate via edit_deck (save: false previews diffs + deltas -> save: true with previewId) and manage_wishlist.",
  ].join("\n"),
  token_budget: [
    "- Pass fields: [...] on get_deck, get_cards, and search_cards to project only needed columns (e.g. ['name','mv','salt']).",
    "- Pass knownCards: [...] to suppress repeated oracle text ('(text unchanged)').",
    "- Pass ifNoneMatch: <fingerprint> on get_deck to get { unchanged: true } (< 20 tokens).",
    "- Metadata-only edit_deck calls collapse into a single summary count; quantity changes list only changed cards.",
    "- Large responses (> 2 KB) include _size: { bytes, approxTokens }.",
  ].join("\n"),
  analyzers: [
    "Opt-in get_deck include sections (heuristic sections start with a verify-against-rules-text note):",
    "- salt: avg salt, top-5 + scores, feel-bad counts, Top 100 salt matches (7d card cache).",
    "- buylist: unowned cards sorted by cheapest price (cents), total, and manage_wishlist payload.",
    "- mv_profile: MV histogram by type, fodder vs payoff counts, reveal-until hit rates, top-5 recursion targets, scaling flags.",
    "- card_advantage: true repeatable/burst, filtering, recursion, theft, 0.5 may-draw vs target (10).",
    "- combat: evasion, haste, protection, and shroud-vs-equip anti-synergies.",
    "- table_notes: <= 120-word pre-game disclosure (bracket, combos, feel-bad, slow-turn).",
    "- rules_notes: one-line annotations for interacting cards actually in the deck.",
  ].join("\n"),
};

export const getHelpBinding = defineBinding({
  name: "get_help",
  title: "MCP tool usage & search cookbook",
  description:
    "Return on-demand reference guides for Proxy Library MCP tools: workflow, token_budget tips, get_deck analyzers, or the synergy search cookbook.",
  scope: "read",
  readOnly: true,
  input: z.object({
    topic: z
      .enum(["workflow", "token_budget", "analyzers", "cookbook"])
      .default("workflow")
      .describe("Help topic: 'workflow', 'token_budget', 'analyzers', or 'cookbook'."),
  }),
  async call(_capabilities, _actor, input) {
    const text = input.topic === "cookbook" ? cookbookText() : (HELP_TOPICS[input.topic] ?? "");
    return ok({ topic: input.topic, text });
  },
  present: (answer) => answer,
  describeError: () => ({ kind: "Unexpected", message: "get_help cannot fail." }),
});
