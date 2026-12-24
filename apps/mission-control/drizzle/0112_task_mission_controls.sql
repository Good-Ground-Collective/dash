ALTER TABLE "task" ADD COLUMN "pause_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "resume_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "stop_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "stop_served_at" timestamp with time zone;