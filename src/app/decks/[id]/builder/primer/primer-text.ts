// Re-exported from decks/core/domain/primer-text.ts so the builder and deck guide share one parser.
export {
  formatNamedLines,
  nonEmptyLines,
  parseInline,
  parseNamedLines,
  parsePrimer,
  withSuggestedSections,
  type PrimerInline,
} from "@/modules/decks/client";

/** Every card name the primer links to, once each, in order. */
export function linkedCardNames(markdown: string): string[] {
  const names = new Set<string>();
  for (const match of markdown.matchAll(/\[\[([^\]]+)\]\]/g)) {
    if (match[1] !== undefined) names.add(match[1].trim());
  }
  return [...names];
}
