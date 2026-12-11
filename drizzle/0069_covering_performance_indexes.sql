-- Covering indexes to turn wide-table heap scans on `printings` and `latest_prices`
-- into Index-Only Scans for /store, /decks, /collection, and price lookups.
CREATE INDEX "printings_featured_art_idx"
  ON "printings" USING btree ("set_code", "id")
  INCLUDE ("artist")
  WHERE "image_uris" IS NOT NULL AND "rarity" IN ('rare', 'mythic');--> statement-breakpoint
CREATE INDEX "printings_oracle_facts_idx"
  ON "printings" USING btree ("oracle_id")
  INCLUDE ("color_identity", "type_line");--> statement-breakpoint
CREATE INDEX "printings_id_oracle_set_idx"
  ON "printings" USING btree ("id")
  INCLUDE ("oracle_id", "set_code");--> statement-breakpoint
CREATE INDEX "latest_prices_lookup_idx"
  ON "latest_prices" USING btree ("printing_id", "finish")
  INCLUDE ("usd_cents", "day");
