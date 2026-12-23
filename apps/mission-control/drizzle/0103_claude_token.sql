CREATE TABLE "claude_token_loan" (
	"claude_token_id" uuid NOT NULL,
	"agent_profile_id" uuid NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	CONSTRAINT "claude_token_loan_claude_token_id_agent_profile_id_pk" PRIMARY KEY("claude_token_id","agent_profile_id")
);
--> statement-breakpoint
CREATE TABLE "claude_token" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"label" text NOT NULL,
	"sealed_token" text NOT NULL,
	"last_four" text NOT NULL,
	"broken_at" timestamp with time zone,
	"broken_reason" text,
	"five_hour_utilization" real,
	"five_hour_resets_at" timestamp with time zone,
	"rate_limit_status" text,
	"observed_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claude_token_five_hour_utilization_check" CHECK ("claude_token"."five_hour_utilization" between 0 and 1)
);
--> statement-breakpoint
ALTER TABLE "claude_token_loan" ADD CONSTRAINT "claude_token_loan_claude_token_id_claude_token_id_fk" FOREIGN KEY ("claude_token_id") REFERENCES "public"."claude_token"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_token_loan" ADD CONSTRAINT "claude_token_loan_agent_profile_id_agent_profile_id_fk" FOREIGN KEY ("agent_profile_id") REFERENCES "public"."agent_profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_token" ADD CONSTRAINT "claude_token_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "claude_token_loan_pinned_unique" ON "claude_token_loan" USING btree ("agent_profile_id") WHERE "claude_token_loan"."pinned";