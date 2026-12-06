ALTER TABLE "artifact_version" ADD COLUMN "verdict_delivered_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "artifact_version" SET "verdict_delivered_at" = now() WHERE "status" <> 'pending';