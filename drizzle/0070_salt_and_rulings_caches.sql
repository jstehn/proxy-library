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
