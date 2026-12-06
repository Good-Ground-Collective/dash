DROP INDEX "mission_stop_pending_idx";--> statement-breakpoint
ALTER TABLE "mission_stop" ADD COLUMN "expired_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_stop_pending_idx" ON "mission_stop" USING btree ("reported_by","session_id") WHERE "mission_stop"."delivered_at" is null and "mission_stop"."expired_at" is null;