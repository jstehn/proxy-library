ALTER TABLE "real_cards" ADD COLUMN "location" text;--> statement-breakpoint
ALTER TABLE "decks" ADD COLUMN "strict_ownership" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "real_cards" ADD CONSTRAINT "real_cards_location_length" CHECK ("real_cards"."location" is null or char_length("real_cards"."location") between 1 and 100);