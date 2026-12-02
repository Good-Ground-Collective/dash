CREATE TABLE "mention_spend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"mention_id" uuid,
	"status" text NOT NULL,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_input_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"spent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mention_spend_status_check" CHECK ("mention_spend"."status" in ('classified', 'failed')),
	CONSTRAINT "mention_spend_tokens_check" CHECK ("mention_spend"."input_tokens" >= 0 and "mention_spend"."cached_input_tokens" >= 0),
	CONSTRAINT "mention_spend_cost_check" CHECK ("mention_spend"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "mention_verdict" (
	"mention_id" uuid PRIMARY KEY NOT NULL,
	"outcome" text NOT NULL,
	"fallback_reason" text,
	"actionable_probability" double precision,
	"urgency_score" double precision,
	"urgency" integer,
	"urgency_probabilities" jsonb,
	"model" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"override" text,
	"overridden_at" timestamp with time zone,
	CONSTRAINT "mention_verdict_outcome_check" CHECK (("mention_verdict"."outcome" = 'classified' and "mention_verdict"."actionable_probability" between 0 and 1 and "mention_verdict"."urgency" between 1 and 5 and "mention_verdict"."urgency_score" is not null and "mention_verdict"."model" is not null and "mention_verdict"."fallback_reason" is null) or ("mention_verdict"."outcome" = 'unclassified' and "mention_verdict"."fallback_reason" is not null)),
	CONSTRAINT "mention_verdict_override_check" CHECK (("mention_verdict"."override" is null) = ("mention_verdict"."overridden_at" is null))
);
--> statement-breakpoint
ALTER TABLE "needs_you_item" DROP CONSTRAINT "needs_you_item_subject_check";--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_provider" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_external_id" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_author" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_excerpt" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_url" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_subject" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "mention_urgency" integer;--> statement-breakpoint
ALTER TABLE "mention_spend" ADD CONSTRAINT "mention_spend_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mention_spend" ADD CONSTRAINT "mention_spend_mention_id_mention_id_fk" FOREIGN KEY ("mention_id") REFERENCES "public"."mention"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mention_verdict" ADD CONSTRAINT "mention_verdict_mention_id_mention_id_fk" FOREIGN KEY ("mention_id") REFERENCES "public"."mention"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mention_spend_spent_at_idx" ON "mention_spend" USING btree ("spent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "mention_spend_mention_spent_at_idx" ON "mention_spend" USING btree ("mention_id","spent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "needs_you_item_open_mention_idx" ON "needs_you_item" USING btree ("owner_user_id","mention_provider","mention_external_id") WHERE "needs_you_item"."resolved_at" is null and "needs_you_item"."kind" = 'mention';--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_mention_urgency_check" CHECK ("needs_you_item"."mention_urgency" is null or "needs_you_item"."mention_urgency" between 1 and 5);--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_subject_check" CHECK (("needs_you_item"."kind" = 'orphaned_objective' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."node_id" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null) or ("needs_you_item"."kind" = 'jira_due_issue' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."connection_id" is not null and "needs_you_item"."issue_key" is not null and "needs_you_item"."issue_summary" is not null and "needs_you_item"."issue_url" is not null and "needs_you_item"."issue_due_date" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null) or ("needs_you_item"."kind" = 'major_break' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."connection_id" is not null and "needs_you_item"."break_repository" is not null and "needs_you_item"."break_workflow" is not null and "needs_you_item"."break_branch" is not null and "needs_you_item"."break_run_number" is not null and "needs_you_item"."break_run_url" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null) or ("needs_you_item"."kind" in ('needs_input', 'stopped_responding') and "needs_you_item"."reported_by" is not null and "needs_you_item"."session_id" is not null and "needs_you_item"."owner_user_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null) or ("needs_you_item"."kind" = 'mention' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."mention_provider" is not null and "needs_you_item"."mention_external_id" is not null and "needs_you_item"."mention_author" is not null and "needs_you_item"."mention_excerpt" is not null and "needs_you_item"."mention_url" is not null and "needs_you_item"."mention_subject" is not null and "needs_you_item"."mention_urgency" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null));