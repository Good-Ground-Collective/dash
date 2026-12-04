CREATE TABLE "review_pick_set" (
	"pull_request_node_id" text PRIMARY KEY NOT NULL,
	"head_sha" text NOT NULL,
	"status" text NOT NULL,
	"picks" jsonb NOT NULL,
	"truncated" boolean NOT NULL,
	"dropped" integer DEFAULT 0 NOT NULL,
	"model" text,
	"failure" text,
	"picked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "review_pick_set_status_check" CHECK ("review_pick_set"."status" in ('picked', 'empty', 'failed')),
	CONSTRAINT "review_pick_set_dropped_check" CHECK ("review_pick_set"."dropped" >= 0)
);
