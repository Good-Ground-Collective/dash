CREATE TABLE "review_pick_trigger" (
	"user_id" uuid NOT NULL,
	"pull_request_node_id" text NOT NULL,
	"first_requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_pick_trigger_user_id_pull_request_node_id_pk" PRIMARY KEY("user_id","pull_request_node_id")
);
--> statement-breakpoint
ALTER TABLE "review_pick_trigger" ADD CONSTRAINT "review_pick_trigger_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;