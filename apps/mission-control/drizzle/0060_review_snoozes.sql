CREATE TABLE "github_review_snooze" (
	"user_id" uuid NOT NULL,
	"pull_request_node_id" text NOT NULL,
	"head_sha" text NOT NULL,
	"snoozed_until" timestamp with time zone NOT NULL,
	"snoozed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "github_review_snooze_user_id_pull_request_node_id_pk" PRIMARY KEY("user_id","pull_request_node_id")
);
--> statement-breakpoint
ALTER TABLE "github_review_snooze" ADD CONSTRAINT "github_review_snooze_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;