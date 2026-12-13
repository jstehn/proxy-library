ALTER TABLE "draft_seats" DROP CONSTRAINT "draft_seats_pack_source_known";--> statement-breakpoint
ALTER TABLE "drafts" DROP CONSTRAINT "drafts_style_known";--> statement-breakpoint
ALTER TABLE "sealed_items" DROP CONSTRAINT "sealed_items_status_known";--> statement-breakpoint
ALTER TABLE "draft_seats" ADD COLUMN "pack_item_ids" jsonb;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "grace_budget_seconds" integer DEFAULT 300 NOT NULL;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "shrinking_timer" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "winston_state" jsonb;--> statement-breakpoint
ALTER TABLE "sealed_items" ADD COLUMN "reserved_ref" text;--> statement-breakpoint
ALTER TABLE "draft_seats" ADD CONSTRAINT "draft_seats_own_packs_items" CHECK (("draft_seats"."pack_source" = 'ownPacks') = ("draft_seats"."pack_item_ids" is not null));--> statement-breakpoint
ALTER TABLE "draft_seats" ADD CONSTRAINT "draft_seats_pack_source_known" CHECK ("draft_seats"."pack_source" in ('entryFee', 'ownPacks'));--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_grace_budget" CHECK ("drafts"."grace_budget_seconds" between 0 and 1800);--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_style_known" CHECK ("drafts"."style" in ('booster', 'sealed', 'cube', 'rochester', 'winston'));--> statement-breakpoint
ALTER TABLE "sealed_items" ADD CONSTRAINT "sealed_items_reserved_ref" CHECK (("sealed_items"."status" = 'reserved') = ("sealed_items"."reserved_ref" is not null));--> statement-breakpoint
ALTER TABLE "sealed_items" ADD CONSTRAINT "sealed_items_status_known" CHECK ("sealed_items"."status" in ('unopened', 'reserved', 'opened'));