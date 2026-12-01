ALTER TABLE "drafts" DROP CONSTRAINT "drafts_seats";--> statement-breakpoint
ALTER TABLE "drafts" ALTER COLUMN "set_code" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "drafts" ADD COLUMN "cube" jsonb;--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_cube_has_list" CHECK (("drafts"."style" = 'cube') = ("drafts"."cube" is not null and "drafts"."set_code" is null));--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_seats" CHECK ("drafts"."max_seats" between 1 and 8);