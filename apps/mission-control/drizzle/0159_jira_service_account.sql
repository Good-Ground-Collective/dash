CREATE TABLE "jira_service_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"site" text NOT NULL,
	"cloud_id" text NOT NULL,
	"base_url" text NOT NULL,
	"client_id" text NOT NULL,
	"sealed_secret" text NOT NULL,
	"sealed_access_token" text NOT NULL,
	"access_token_expires_at" timestamp with time zone NOT NULL,
	"account_id" text NOT NULL,
	"account_name" text NOT NULL,
	"missing_permissions" text[] NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"broken_at" timestamp with time zone,
	"broken_reason" text,
	"added_by" uuid,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "jira_service_account_broken_check" CHECK (("jira_service_account"."broken_at" IS NULL) = ("jira_service_account"."broken_reason" IS NULL)),
	CONSTRAINT "jira_service_account_broken_reason_check" CHECK (broken_reason IN ('sign-in-refused', 'no-site-access'))
);
--> statement-breakpoint
ALTER TABLE "jira_service_account" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jira_service_account" ADD CONSTRAINT "jira_service_account_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jira_service_account" ADD CONSTRAINT "jira_service_account_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "jira_service_account_workspace_site_idx" ON "jira_service_account" USING btree ("workspace_id","site");--> statement-breakpoint
CREATE POLICY "jira_service_account_workspace" ON "jira_service_account" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);