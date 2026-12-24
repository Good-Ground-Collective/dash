ALTER TABLE "task" ADD COLUMN "mission_objective_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "mission_scope_kind" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "mission_scope_id" text;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "claude_token_pin_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "mission_settings" jsonb;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_claude_token_pin_id_claude_token_id_fk" FOREIGN KEY ("claude_token_pin_id") REFERENCES "public"."claude_token"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "task_open_mission_idx" ON "task" USING btree ("owner_user_id","mission_objective_id") WHERE "task"."mission_objective_id" is not null and "task"."state" in ('queued', 'running', 'waiting_on_you', 'resumable');--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_mission_columns_check" CHECK (num_nonnulls("task"."mission_objective_id", "task"."mission_scope_kind", "task"."mission_scope_id", "task"."mission_settings") in (0, 4));--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_mission_scope_kind_check" CHECK ("task"."mission_scope_kind" is null or "task"."mission_scope_kind" in ('epic', 'initiative'));