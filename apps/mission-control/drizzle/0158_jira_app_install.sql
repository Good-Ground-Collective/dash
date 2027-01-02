CREATE TABLE "jira_app_install" (
	"installation_id" text PRIMARY KEY NOT NULL,
	"cloud_id" text NOT NULL,
	"site" text NOT NULL,
	"base_url" text NOT NULL,
	"environment" text NOT NULL,
	"app_version" text NOT NULL,
	"account_id" text,
	"sealed_login" text,
	"login_expires_at" timestamp with time zone,
	"installed_at" timestamp with time zone NOT NULL,
	"last_call_at" timestamp with time zone NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX "jira_app_install_site_idx" ON "jira_app_install" USING btree ("site","environment");