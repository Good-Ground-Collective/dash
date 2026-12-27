CREATE TABLE "jira_site_webhook" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"site" text NOT NULL,
	"sealed_secret" text NOT NULL,
	"jira_webhook_id" text,
	"registered_by" uuid,
	"registered_at" timestamp with time zone,
	"rotated_at" timestamp with time zone,
	"last_delivery_at" timestamp with time zone,
	"last_delivery_event" text
);
--> statement-breakpoint
ALTER TABLE "jira_site_webhook" ADD CONSTRAINT "jira_site_webhook_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jira_site_webhook" ADD CONSTRAINT "jira_site_webhook_registered_by_connection_id_fk" FOREIGN KEY ("registered_by") REFERENCES "public"."connection"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "jira_site_webhook_workspace_site_idx" ON "jira_site_webhook" USING btree ("workspace_id","site");