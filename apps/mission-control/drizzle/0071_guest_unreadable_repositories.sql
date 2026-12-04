ALTER TABLE "github_repo" ADD COLUMN "default_branch_unreadable_reason" text;--> statement-breakpoint
ALTER TABLE "github_sync" ADD COLUMN "default_branch_notice" text;