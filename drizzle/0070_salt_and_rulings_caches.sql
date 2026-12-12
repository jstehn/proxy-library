CREATE TABLE "edhrec_card_salt" (
	"oracle_id" text PRIMARY KEY NOT NULL,
	"card_name" text NOT NULL,
	"slug" text NOT NULL,
	"salt" double precision,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "edhrec_card_salt_range" CHECK ("edhrec_card_salt"."salt" is null or ("edhrec_card_salt"."salt" >= 0 and "edhrec_card_salt"."salt" <= 4))
);
--> statement-breakpoint
CREATE TABLE "edhrec_salt_top100" (
	"rank" smallint PRIMARY KEY NOT NULL,
	"card_name" text NOT NULL,
	"slug" text NOT NULL,
	"oracle_id" text,
	"salt" double precision NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL,
	CONSTRAINT "edhrec_salt_top100_rank_range" CHECK ("edhrec_salt_top100"."rank" between 1 and 100),
	CONSTRAINT "edhrec_salt_top100_score_range" CHECK ("edhrec_salt_top100"."salt" >= 0 and "edhrec_salt_top100"."salt" <= 4)
);
--> statement-breakpoint
CREATE TABLE "scryfall_card_rulings" (
	"oracle_id" text PRIMARY KEY NOT NULL,
	"rulings_json" jsonb NOT NULL,
	"fetched_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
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
	CONSTRAINT "operation_events_kind_check" CHECK ("operation_events"."kind" in ('page', 'action', 'tool', 'mcp', 'route', 'job')),
	CONSTRAINT "operation_events_outcome_check" CHECK ("operation_events"."outcome" in ('ok', 'failed', 'defect'))
);
--> statement-breakpoint
CREATE INDEX "operation_events_occurred_idx" ON "operation_events" USING btree ("occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "operation_events_label_occurred_idx" ON "operation_events" USING btree ("label","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "operation_events_user_occurred_idx" ON "operation_events" USING btree ("user_id","occurred_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "product_values_price_day_idx" ON "product_values" USING btree ("price_day");