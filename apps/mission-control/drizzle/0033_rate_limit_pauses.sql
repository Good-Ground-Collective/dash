ALTER TABLE "github_sync" ADD COLUMN "rate_limited_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "objective_sync" ADD COLUMN "rate_limited_until" timestamp with time zone;