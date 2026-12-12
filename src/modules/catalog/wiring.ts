import { pickForAdmin } from "@/modules/accounts";
import type { DbExecutor } from "@/shared/db";
import { pick } from "@/shared/kernel";
import type { Catalog } from "./make-catalog";
import { printingCards } from "./cards";
import type { RulingsLookupService, SaltLookupService } from "./outside";

// The catalog's capabilities (ADR 0026): only what callers use. The two image ones are for routes,
// which have no player. The sync and the other jobs belong to the worker, which holds the service.

export function wireCatalogCapabilities(
  dependencies: Readonly<{
    catalog: Catalog;
    db: DbExecutor;
    saltLookup: SaltLookupService;
    rulingsLookup: RulingsLookupService;
  }>,
) {
  const { catalog, db, saltLookup, rulingsLookup } = dependencies;
  return {
    catalog: {
      ...pick(catalog, "imageFor", "artworkFor"),
      ...pickForAdmin(
        catalog,
        "choosePhoto",
        "clearPhotoChoice",
        "enableStandardSets",
        "requestSync",
        "setPageSlug",
        "setSetEnabled",
      ),
    },
    /** Card details for printings, for the selected-card panel and previews. */
    printingDetails: (printingIds: readonly string[]) => printingCards(db, printingIds),
    /** Cached EDHREC per-card salt (7d TTL) and Top 100 salt list (24h TTL). */
    saltLookup,
    /** Cached Scryfall card rulings (24h TTL). */
    rulingsLookup,
  };
}
