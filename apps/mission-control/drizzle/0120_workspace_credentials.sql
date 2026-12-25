ALTER TABLE "connection_github_guest_credential" DROP CONSTRAINT "connection_github_guest_credential_connection_id_connection_id_fk";--> statement-breakpoint
ALTER TABLE "connection_jira_credential" DROP CONSTRAINT "connection_jira_credential_connection_id_connection_id_fk";--> statement-breakpoint
DROP INDEX "connection_github_guest_credential_person_org_idx";--> statement-breakpoint
DROP INDEX "connection_jira_credential_person_site_email_idx";--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "connection_github_guest_credential" SET "workspace_id" = "connection"."workspace_id"
FROM "connection" WHERE "connection"."id" = "connection_github_guest_credential"."connection_id";--> statement-breakpoint
UPDATE "connection_jira_credential" SET "workspace_id" = "connection"."workspace_id"
FROM "connection" WHERE "connection"."id" = "connection_jira_credential"."connection_id";--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ADD CONSTRAINT "connection_github_guest_credential_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ADD CONSTRAINT "connection_github_guest_credential_connection_workspace_fk" FOREIGN KEY ("connection_id","workspace_id") REFERENCES "public"."connection"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD CONSTRAINT "connection_jira_credential_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD CONSTRAINT "connection_jira_credential_connection_workspace_fk" FOREIGN KEY ("connection_id","workspace_id") REFERENCES "public"."connection"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connection_github_guest_credential_workspace_person_org_idx" ON "connection_github_guest_credential" USING btree ("workspace_id","connected_by","organization");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_jira_credential_workspace_person_site_email_idx" ON "connection_jira_credential" USING btree ("workspace_id","connected_by","site","email");