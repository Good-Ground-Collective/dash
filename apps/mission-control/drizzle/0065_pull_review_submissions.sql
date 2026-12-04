CREATE TABLE "github_pull_review_submission" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"idempotency_key" uuid NOT NULL,
	"pull_request_node_id" text NOT NULL,
	"connection_id" uuid,
	"connection_kind" text NOT NULL,
	"repository" text NOT NULL,
	"number" integer NOT NULL,
	"event" text NOT NULL,
	"body" text,
	"commit_id" text NOT NULL,
	"posted_as" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"github_review_id" text,
	"github_review_url" text,
	"error_code" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "github_pull_review_submission_status_check" CHECK ("github_pull_review_submission"."status" in ('pending', 'submitted', 'failed')),
	CONSTRAINT "github_pull_review_submission_event_check" CHECK ("github_pull_review_submission"."event" in ('APPROVE', 'REQUEST_CHANGES', 'COMMENT')),
	CONSTRAINT "github_pull_review_submission_connection_kind_check" CHECK ("github_pull_review_submission"."connection_kind" in ('owned', 'guest')),
	CONSTRAINT "github_pull_review_submission_outcome_check" CHECK (("github_pull_review_submission"."status" = 'pending' and "github_pull_review_submission"."finished_at" is null and "github_pull_review_submission"."github_review_id" is null and "github_pull_review_submission"."github_review_url" is null and "github_pull_review_submission"."error_code" is null) or ("github_pull_review_submission"."status" = 'submitted' and "github_pull_review_submission"."finished_at" is not null and "github_pull_review_submission"."github_review_id" is not null and "github_pull_review_submission"."github_review_url" is not null and "github_pull_review_submission"."error_code" is null) or ("github_pull_review_submission"."status" = 'failed' and "github_pull_review_submission"."finished_at" is not null and "github_pull_review_submission"."error_code" is not null and "github_pull_review_submission"."github_review_id" is null and "github_pull_review_submission"."github_review_url" is null))
);
--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ADD CONSTRAINT "github_pull_review_submission_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ADD CONSTRAINT "github_pull_review_submission_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "github_pull_review_submission_key_idx" ON "github_pull_review_submission" USING btree ("user_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "github_pull_review_submission_requested_idx" ON "github_pull_review_submission" USING btree ("user_id","requested_at");