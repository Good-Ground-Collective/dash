ALTER TABLE "artifact" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "artifact" SET "workspace_id" = "service_profile"."workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "artifact"."service_profile_id";--> statement-breakpoint
ALTER TABLE "artifact" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact" ADD CONSTRAINT "artifact_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artifact_workspace_idx" ON "artifact" USING btree ("workspace_id");