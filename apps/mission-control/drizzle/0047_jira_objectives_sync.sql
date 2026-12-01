CREATE TABLE "connection_rate_limit_pause" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"paused_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "objective_sync" ADD COLUMN "dropped_keys" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "connection_rate_limit_pause" ADD CONSTRAINT "connection_rate_limit_pause_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "connection_rate_limit_pause" ("connection_id", "paused_until") SELECT "connection_id", "rate_limited_until" FROM "jira_due_sync" WHERE "rate_limited_until" > now() ON CONFLICT ("connection_id") DO UPDATE SET "paused_until" = greatest("connection_rate_limit_pause"."paused_until", excluded."paused_until");--> statement-breakpoint
ALTER TABLE "jira_due_sync" DROP COLUMN "rate_limited_until";