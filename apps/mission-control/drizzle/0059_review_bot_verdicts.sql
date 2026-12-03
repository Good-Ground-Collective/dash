CREATE TABLE "github_review_bot_review" (
	"connection_id" uuid NOT NULL,
	"pull_request_node_id" text NOT NULL,
	"head_sha" text NOT NULL,
	"state" text NOT NULL,
	"submitted_at" timestamp with time zone NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "github_review_bot_review_connection_id_pull_request_node_id_pk" PRIMARY KEY("connection_id","pull_request_node_id")
);
--> statement-breakpoint
ALTER TABLE "github_pull_request" ADD COLUMN "additions" integer;--> statement-breakpoint
ALTER TABLE "github_pull_request" ADD COLUMN "deletions" integer;--> statement-breakpoint
ALTER TABLE "github_pull_request" ADD COLUMN "changed_files" integer;--> statement-breakpoint
ALTER TABLE "github_review_bot_review" ADD CONSTRAINT "github_review_bot_review_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;