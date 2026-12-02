CREATE TABLE "error_groups" (
	"fingerprint" text PRIMARY KEY NOT NULL,
	"source" text NOT NULL,
	"title" text NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"count" integer NOT NULL,
	"status" text NOT NULL,
	"status_build" text,
	"status_reason" text,
	"status_changed_at" timestamp with time zone,
	"first_build" text NOT NULL,
	"last_build" text NOT NULL,
	CONSTRAINT "error_groups_source_check" CHECK ("error_groups"."source" in ('server', 'worker', 'browser')),
	CONSTRAINT "error_groups_status_check" CHECK ("error_groups"."status" in ('open', 'resolved', 'ignored'))
);
--> statement-breakpoint
CREATE TABLE "error_occurrences" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"fingerprint" text NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"request_id" text,
	"user_id" text,
	"label" text NOT NULL,
	"path" text,
	"digest" text,
	"build" text NOT NULL,
	"stack" text,
	"details" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "error_occurrences" ADD CONSTRAINT "error_occurrences_fingerprint_error_groups_fingerprint_fk" FOREIGN KEY ("fingerprint") REFERENCES "public"."error_groups"("fingerprint") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "error_groups_last_seen_idx" ON "error_groups" USING btree ("last_seen_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "error_occurrences_group_idx" ON "error_occurrences" USING btree ("fingerprint","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "error_occurrences_occurred_idx" ON "error_occurrences" USING btree ("occurred_at");