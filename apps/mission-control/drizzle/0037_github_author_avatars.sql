ALTER TABLE "github_issue" ADD COLUMN "author_avatar_url" text;--> statement-breakpoint
ALTER TABLE "github_pull_request" ADD COLUMN "author_avatar_url" text;--> statement-breakpoint
ALTER TABLE "github_release" ADD COLUMN "author_avatar_url" text;