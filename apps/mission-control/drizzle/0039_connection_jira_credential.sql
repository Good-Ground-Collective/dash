CREATE TABLE "connection_jira_credential" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"connected_by" uuid NOT NULL,
	"site" text NOT NULL,
	"email" text NOT NULL,
	"sealed_token" text NOT NULL,
	"last_four" text NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD CONSTRAINT "connection_jira_credential_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD CONSTRAINT "connection_jira_credential_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connection_jira_credential_person_site_email_idx" ON "connection_jira_credential" USING btree ("connected_by","site","email");