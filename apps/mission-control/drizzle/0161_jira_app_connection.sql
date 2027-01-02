CREATE TABLE "jira_app_connection" (
	"workspace_id" uuid NOT NULL,
	"site" text NOT NULL,
	"cloud_id" text NOT NULL,
	"connected_by" uuid,
	"connected_at" timestamp with time zone NOT NULL,
	CONSTRAINT "jira_app_connection_workspace_id_site_pk" PRIMARY KEY("workspace_id","site")
);
--> statement-breakpoint
ALTER TABLE "jira_app_connection" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jira_service_account" ADD COLUMN "broken_tried_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jira_app_install" ADD COLUMN "missing_permissions" text[];--> statement-breakpoint
ALTER TABLE "jira_app_install" ADD COLUMN "checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jira_app_connection" ADD CONSTRAINT "jira_app_connection_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jira_app_connection" ADD CONSTRAINT "jira_app_connection_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "jira_app_connection_workspace" ON "jira_app_connection" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);