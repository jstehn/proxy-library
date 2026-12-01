CREATE TABLE "limited_ratings" (
	"set_code" text NOT NULL,
	"oracle_id" text NOT NULL,
	"games_in_hand" integer NOT NULL,
	"win_rate_in_hand" double precision NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "limited_ratings_set_code_oracle_id_pk" PRIMARY KEY("set_code","oracle_id"),
	CONSTRAINT "limited_ratings_games" CHECK ("limited_ratings"."games_in_hand" > 0),
	CONSTRAINT "limited_ratings_win_rate" CHECK ("limited_ratings"."win_rate_in_hand" >= 0 and "limited_ratings"."win_rate_in_hand" <= 1)
);
--> statement-breakpoint
CREATE INDEX "limited_ratings_oracle_idx" ON "limited_ratings" USING btree ("oracle_id");