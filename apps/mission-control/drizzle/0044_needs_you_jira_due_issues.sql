CREATE TABLE "jira_due_sync" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"last_attempted_at" timestamp with time zone NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"truncated" boolean,
	"rate_limited_until" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "needs_you_item" DROP CONSTRAINT "needs_you_item_subject_check";--> statement-breakpoint
DROP INDEX "needs_you_item_open_idx";--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "connection_id" uuid;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "issue_key" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "issue_summary" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "issue_url" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "issue_due_date" date;--> statement-breakpoint
ALTER TABLE "jira_due_sync" ADD CONSTRAINT "jira_due_sync_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "needs_you_item_open_jira_idx" ON "needs_you_item" USING btree ("connection_id","issue_key") WHERE "needs_you_item"."resolved_at" is null and "needs_you_item"."kind" = 'jira_due_issue';--> statement-breakpoint
CREATE UNIQUE INDEX "needs_you_item_open_idx" ON "needs_you_item" USING btree ("reported_by","session_id","agent_id") WHERE "needs_you_item"."resolved_at" is null and "needs_you_item"."kind" in ('needs_input', 'stopped_responding');--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_subject_check" CHECK (("needs_you_item"."kind" = 'orphaned_objective' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."node_id" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null) or ("needs_you_item"."kind" = 'jira_due_issue' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."connection_id" is not null and "needs_you_item"."issue_key" is not null and "needs_you_item"."issue_summary" is not null and "needs_you_item"."issue_url" is not null and "needs_you_item"."issue_due_date" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null) or ("needs_you_item"."kind" in ('needs_input', 'stopped_responding') and "needs_you_item"."reported_by" is not null and "needs_you_item"."session_id" is not null and "needs_you_item"."owner_user_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null));