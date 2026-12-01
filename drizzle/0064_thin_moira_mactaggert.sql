ALTER TABLE "drafts" DROP CONSTRAINT "drafts_style_known";--> statement-breakpoint
ALTER TABLE "drafts" ADD CONSTRAINT "drafts_style_known" CHECK ("drafts"."style" in ('booster', 'sealed', 'cube'));