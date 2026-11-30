CREATE TABLE "user_summary_setting" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agent_summary_spend" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid,
	"status" text NOT NULL,
	"model" text,
	"input_tokens" integer DEFAULT 0 NOT NULL,
	"cached_input_tokens" integer DEFAULT 0 NOT NULL,
	"output_tokens" integer DEFAULT 0 NOT NULL,
	"reasoning_tokens" integer DEFAULT 0 NOT NULL,
	"cost_micro_usd" bigint DEFAULT 0 NOT NULL,
	"spent_at" timestamp with time zone NOT NULL,
	CONSTRAINT "agent_summary_spend_status_check" CHECK ("agent_summary_spend"."status" in ('written', 'failed')),
	CONSTRAINT "agent_summary_spend_tokens_check" CHECK ("agent_summary_spend"."input_tokens" >= 0 and "agent_summary_spend"."cached_input_tokens" >= 0 and "agent_summary_spend"."output_tokens" >= 0 and "agent_summary_spend"."reasoning_tokens" >= 0),
	CONSTRAINT "agent_summary_spend_cost_check" CHECK ("agent_summary_spend"."cost_micro_usd" >= 0)
);
--> statement-breakpoint
ALTER TABLE "agent_session" ADD COLUMN "short_summary" text;--> statement-breakpoint
ALTER TABLE "agent_session" ADD COLUMN "short_summary_source" text;--> statement-breakpoint
ALTER TABLE "user_summary_setting" ADD CONSTRAINT "user_summary_setting_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_summary_spend" ADD CONSTRAINT "agent_summary_spend_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_summary_spend_spent_at_idx" ON "agent_summary_spend" USING btree ("spent_at");