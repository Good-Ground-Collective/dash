CREATE TABLE "review_pick_spend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"pull_request_node_id" text NOT NULL,
	"head_sha" text NOT NULL,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"reasoning_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"spent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "review_pick_spend_tokens_check" CHECK ("review_pick_spend"."input_tokens" >= 0 and "review_pick_spend"."cached_input_tokens" >= 0 and "review_pick_spend"."output_tokens" >= 0 and "review_pick_spend"."reasoning_tokens" >= 0),
	CONSTRAINT "review_pick_spend_cost_check" CHECK ("review_pick_spend"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "review_pick_spend" ADD CONSTRAINT "review_pick_spend_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "review_pick_spend_spent_at_idx" ON "review_pick_spend" USING btree ("spent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "review_pick_spend_pull_request_head_spent_at_idx" ON "review_pick_spend" USING btree ("pull_request_node_id","head_sha","spent_at");