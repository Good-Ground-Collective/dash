ALTER TABLE "artifact_render" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact_render" ADD COLUMN "claim_id" uuid;--> statement-breakpoint
ALTER TABLE "artifact_version" ADD COLUMN "verdict_delivered_at" timestamp with time zone;--> statement-breakpoint
UPDATE "artifact_version" SET "verdict_delivered_at" = now() WHERE "status" <> 'pending';
