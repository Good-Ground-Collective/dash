ALTER TABLE "task" ADD COLUMN "agent_profile_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "claude_token_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_agent_profile_id_agent_profile_id_fk" FOREIGN KEY ("agent_profile_id") REFERENCES "public"."agent_profile"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_claude_token_id_claude_token_id_fk" FOREIGN KEY ("claude_token_id") REFERENCES "public"."claude_token"("id") ON DELETE set null ON UPDATE no action;