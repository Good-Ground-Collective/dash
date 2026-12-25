ALTER TABLE "agent_heartbeat" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_session_usage" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_session" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_heartbeat" ADD CONSTRAINT "agent_heartbeat_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_session_usage" ADD CONSTRAINT "agent_session_usage_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_session" ADD CONSTRAINT "agent_session_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
UPDATE "agent_heartbeat" SET "workspace_id" = COALESCE(
	(SELECT "workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "agent_heartbeat"."reported_by"),
	(SELECT "id" FROM "workspace" ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id" LIMIT 1)
);--> statement-breakpoint
DELETE FROM "agent_heartbeat" WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "agent_heartbeat" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
UPDATE "agent_session_usage" SET "workspace_id" = COALESCE(
	(SELECT "workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "agent_session_usage"."reported_by"),
	(SELECT "id" FROM "workspace" ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id" LIMIT 1)
);--> statement-breakpoint
DELETE FROM "agent_session_usage" WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "agent_session_usage" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
UPDATE "agent_session" SET "workspace_id" = COALESCE(
	(SELECT "workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "agent_session"."reported_by"),
	(SELECT "id" FROM "workspace" ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id" LIMIT 1)
);--> statement-breakpoint
DELETE FROM "agent_session" WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "agent_session" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
CREATE INDEX "agent_heartbeat_workspace_id_idx" ON "agent_heartbeat" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "agent_session_usage_workspace_id_idx" ON "agent_session_usage" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "agent_session_workspace_id_updated_at_idx" ON "agent_session" USING btree ("workspace_id","updated_at");