CREATE TABLE "deck_folders" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "deck_folders_name_length" CHECK (char_length("deck_folders"."name") between 1 and 40)
);
--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "folder_id" bigint;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "tags" text[] DEFAULT '{}'::text[] NOT NULL;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "archived" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "deck_folders" ADD CONSTRAINT "deck_folders_owner_id_players_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."players"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "deck_folders_owner_idx" ON "deck_folders" USING btree ("owner_id");--> statement-breakpoint
CREATE UNIQUE INDEX "deck_folders_owner_name_idx" ON "deck_folders" USING btree ("owner_id",lower("name"));--> statement-breakpoint
ALTER TABLE "decks" ADD CONSTRAINT "decks_folder_id_deck_folders_id_fk" FOREIGN KEY ("folder_id") REFERENCES "public"."deck_folders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decks_folder_idx" ON "decks" USING btree ("folder_id");