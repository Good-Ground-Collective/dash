ALTER TABLE "github_check" ADD COLUMN "workflow_run_id" bigint;--> statement-breakpoint
ALTER TABLE "github_check" ADD COLUMN "job_id" bigint;--> statement-breakpoint
ALTER TABLE "github_check" ADD COLUMN "description" text;--> statement-breakpoint
CREATE INDEX "github_check_job_id_idx" ON "github_check" USING btree ("job_id");