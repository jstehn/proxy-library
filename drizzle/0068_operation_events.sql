CREATE TABLE "operation_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"request_id" text,
	"user_id" text,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"outcome" text NOT NULL,
	"error_kind" text,
	"wall_ms" real NOT NULL,
	"sql_count" integer NOT NULL,
	"build" text NOT NULL,
	CONSTRAINT "operation_events_kind_check" CHECK ("kind" in ('page', 'action', 'tool', 'mcp', 'route', 'job')),
	CONSTRAINT "operation_events_outcome_check" CHECK ("outcome" in ('ok', 'failed', 'defect'))
);--> statement-breakpoint
CREATE INDEX "operation_events_occurred_idx" ON "operation_events" USING btree ("occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "operation_events_label_occurred_idx" ON "operation_events" USING btree ("label","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "operation_events_user_occurred_idx" ON "operation_events" USING btree ("user_id","occurred_at" DESC NULLS LAST);
