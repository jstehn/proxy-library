CREATE TABLE "notification_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"webhook_url" text,
	"notify_trades" boolean DEFAULT false NOT NULL,
	"notify_wishlist_alerts" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wishlist_alert_log" (
	"wish_id" bigint PRIMARY KEY NOT NULL,
	"alerted_price_cents" integer NOT NULL,
	"alerted_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trades" DROP CONSTRAINT "trades_status_known";--> statement-breakpoint
ALTER TABLE "trades" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "notification_settings" ADD CONSTRAINT "notification_settings_user_id_players_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."players"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist_alert_log" ADD CONSTRAINT "wishlist_alert_log_wish_id_wishes_id_fk" FOREIGN KEY ("wish_id") REFERENCES "public"."wishes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trades_open_expires_idx" ON "trades" USING btree ("expires_at") WHERE "trades"."status" = 'proposed';--> statement-breakpoint
ALTER TABLE "trades" ADD CONSTRAINT "trades_status_known" CHECK ("trades"."status" in ('proposed', 'accepted', 'declined', 'cancelled', 'countered', 'expired'));