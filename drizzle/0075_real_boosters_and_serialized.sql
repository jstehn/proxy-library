CREATE TABLE "real_product_pulls" (
	"id" serial PRIMARY KEY NOT NULL,
	"real_product_id" integer NOT NULL,
	"printing_id" text NOT NULL,
	"finish" text NOT NULL,
	"quantity" integer NOT NULL,
	"added_at" timestamp with time zone NOT NULL,
	CONSTRAINT "real_product_pulls_quantity" CHECK ("real_product_pulls"."quantity" between 1 and 9999),
	CONSTRAINT "real_product_pulls_finish_known" CHECK ("real_product_pulls"."finish" in ('nonfoil', 'foil', 'etched'))
);
--> statement-breakpoint
CREATE TABLE "real_serialized_copies" (
	"id" serial PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"printing_id" text NOT NULL,
	"finish" text NOT NULL,
	"serial_number" integer NOT NULL,
	"max_serial" integer NOT NULL,
	"location" text,
	"added_at" timestamp with time zone NOT NULL,
	CONSTRAINT "real_serialized_copies_finish_known" CHECK ("real_serialized_copies"."finish" in ('nonfoil', 'foil', 'etched')),
	CONSTRAINT "real_serialized_copies_serial_range" CHECK ("real_serialized_copies"."serial_number" between 1 and "real_serialized_copies"."max_serial"),
	CONSTRAINT "real_serialized_copies_max_serial_range" CHECK ("real_serialized_copies"."max_serial" between 1 and 999999),
	CONSTRAINT "real_serialized_copies_location_length" CHECK ("real_serialized_copies"."location" is null or char_length("real_serialized_copies"."location") between 1 and 100)
);
--> statement-breakpoint
ALTER TABLE "real_product_pulls" ADD CONSTRAINT "real_product_pulls_real_product_id_real_products_id_fk" FOREIGN KEY ("real_product_id") REFERENCES "public"."real_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "real_product_pulls" ADD CONSTRAINT "real_product_pulls_printing_id_printings_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "real_serialized_copies" ADD CONSTRAINT "real_serialized_copies_user_id_players_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."players"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "real_serialized_copies" ADD CONSTRAINT "real_serialized_copies_printing_id_printings_id_fk" FOREIGN KEY ("printing_id") REFERENCES "public"."printings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "real_product_pulls_product_idx" ON "real_product_pulls" USING btree ("real_product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "real_serialized_copies_unique_serial_idx" ON "real_serialized_copies" USING btree ("user_id","printing_id","finish","serial_number");