CREATE TABLE "github_connection_review_bots" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"logins" text[] NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DELETE FROM "github_review_bot_review";--> statement-breakpoint
ALTER TABLE "github_review_bot_review" DROP CONSTRAINT "github_review_bot_review_connection_id_pull_request_node_id_pk";--> statement-breakpoint
ALTER TABLE "github_review_bot_review" ADD COLUMN "reviewer_login" text NOT NULL;--> statement-breakpoint
ALTER TABLE "github_review_bot_review" ADD CONSTRAINT "github_review_bot_review_connection_id_pull_request_node_id_reviewer_login_pk" PRIMARY KEY("connection_id","pull_request_node_id","reviewer_login");--> statement-breakpoint
ALTER TABLE "github_connection_review_bots" ADD CONSTRAINT "github_connection_review_bots_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;
