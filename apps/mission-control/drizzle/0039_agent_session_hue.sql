ALTER TABLE "agent_session" ADD COLUMN "hue" text DEFAULT 'neutral' NOT NULL;
--> statement-breakpoint
UPDATE "agent_session" SET "hue" = "service_profile"."hue" FROM "service_profile" WHERE "service_profile"."principal_id" = "agent_session"."reported_by";
