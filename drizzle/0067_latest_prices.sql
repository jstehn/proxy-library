CREATE TABLE "latest_prices" (
	"printing_id" text NOT NULL REFERENCES "printings"("id") ON DELETE CASCADE,
	"finish" text NOT NULL,
	"day" date NOT NULL,
	"usd_cents" bigint NOT NULL,
	CONSTRAINT "latest_prices_printing_id_finish_pk" PRIMARY KEY("printing_id","finish")
);--> statement-breakpoint
CREATE INDEX "latest_prices_day_printing_idx" ON "latest_prices" USING btree ("day","printing_id","finish","usd_cents");--> statement-breakpoint
CREATE INDEX "product_values_price_day_idx" ON "product_values" USING btree ("price_day");--> statement-breakpoint
INSERT INTO "latest_prices" ("printing_id", "finish", "day", "usd_cents")
SELECT DISTINCT ON ("printing_id", "finish") "printing_id", "finish", "day", "usd_cents"
  FROM "price_snapshots"
 ORDER BY "printing_id", "finish", "day" DESC
ON CONFLICT ("printing_id", "finish") DO UPDATE
  SET "day" = EXCLUDED."day",
      "usd_cents" = EXCLUDED."usd_cents"
 WHERE EXCLUDED."day" >= "latest_prices"."day";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_latest_prices_upsert"() RETURNS trigger AS $$
BEGIN
  INSERT INTO "latest_prices" ("printing_id", "finish", "day", "usd_cents")
  SELECT DISTINCT ON ("printing_id", "finish") "printing_id", "finish", "day", "usd_cents"
    FROM "changed"
   ORDER BY "printing_id", "finish", "day" DESC
  ON CONFLICT ("printing_id", "finish") DO UPDATE
    SET "day" = EXCLUDED."day",
        "usd_cents" = EXCLUDED."usd_cents"
   WHERE EXCLUDED."day" >= "latest_prices"."day";
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "price_snapshots_latest_insert"
  AFTER INSERT ON "price_snapshots"
  REFERENCING NEW TABLE AS "changed"
  FOR EACH STATEMENT EXECUTE FUNCTION "sync_latest_prices_upsert"();--> statement-breakpoint
CREATE TRIGGER "price_snapshots_latest_update"
  AFTER UPDATE ON "price_snapshots"
  REFERENCING NEW TABLE AS "changed"
  FOR EACH STATEMENT EXECUTE FUNCTION "sync_latest_prices_upsert"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_latest_prices_delete"() RETURNS trigger AS $$
BEGIN
  DELETE FROM "latest_prices" lp
   USING (SELECT DISTINCT "printing_id", "finish" FROM "removed") d
   WHERE lp."printing_id" = d."printing_id" AND lp."finish" = d."finish";
  INSERT INTO "latest_prices" ("printing_id", "finish", "day", "usd_cents")
  SELECT DISTINCT ON (ps."printing_id", ps."finish")
         ps."printing_id", ps."finish", ps."day", ps."usd_cents"
    FROM "price_snapshots" ps
    JOIN (SELECT DISTINCT "printing_id", "finish" FROM "removed") d
      ON ps."printing_id" = d."printing_id" AND ps."finish" = d."finish"
   ORDER BY ps."printing_id", ps."finish", ps."day" DESC;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "price_snapshots_latest_delete"
  AFTER DELETE ON "price_snapshots"
  REFERENCING OLD TABLE AS "removed"
  FOR EACH STATEMENT EXECUTE FUNCTION "sync_latest_prices_delete"();--> statement-breakpoint
CREATE OR REPLACE FUNCTION "sync_latest_prices_truncate"() RETURNS trigger AS $$
BEGIN
  DELETE FROM "latest_prices";
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;--> statement-breakpoint
CREATE TRIGGER "price_snapshots_latest_truncate"
  AFTER TRUNCATE ON "price_snapshots"
  FOR EACH STATEMENT EXECUTE FUNCTION "sync_latest_prices_truncate"();
