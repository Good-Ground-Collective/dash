CREATE TABLE "connection_jira_follow" (
	"connection_id" uuid NOT NULL,
	"issue_key" text NOT NULL,
	"summary" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "connection_jira_follow_connection_id_issue_key_pk" PRIMARY KEY("connection_id","issue_key")
);
--> statement-breakpoint
ALTER TABLE "connection_jira_follow" ADD CONSTRAINT "connection_jira_follow_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;