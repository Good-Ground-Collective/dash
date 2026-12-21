CREATE TABLE "research_thread" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"scope_kind" text,
	"scope_id" text,
	"ticket_ref" text,
	"repository" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	CONSTRAINT "research_thread_status_check" CHECK ("research_thread"."status" in ('open', 'answered')),
	CONSTRAINT "research_thread_scope_kind_check" CHECK ("research_thread"."scope_kind" is null or "research_thread"."scope_kind" in ('initiative', 'epic'))
);
--> statement-breakpoint
CREATE TABLE "task_settings" (
	"owner_user_id" uuid PRIMARY KEY NOT NULL,
	"default_bench_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "task" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"thread_id" uuid NOT NULL,
	"parent_task_id" uuid,
	"origin" text NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"service_profile_id" uuid,
	"bench_name" text NOT NULL,
	"kind" text NOT NULL,
	"question" text NOT NULL,
	"repository" text,
	"links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"state" text DEFAULT 'queued' NOT NULL,
	"failure_reason" text,
	"failure_message" text,
	"claim_id" uuid,
	"lease_expires_at" timestamp with time zone,
	"claimed_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"cancel_requested_at" timestamp with time zone,
	"session_id" text,
	"question_id" text,
	"result_artifact_id" text,
	"result_artifact_version" integer,
	"answer" text,
	"cost_usd" numeric,
	"num_turns" integer,
	"last_seq" integer,
	"queued_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_state_check" CHECK ("task"."state" in ('queued', 'running', 'waiting_on_you', 'done', 'failed', 'cancelled')),
	CONSTRAINT "task_origin_check" CHECK ("task"."origin" in ('new', 'follow_up', 'retry'))
);
--> statement-breakpoint
ALTER TABLE "device_code" ADD COLUMN "tasks" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "research_thread" ADD CONSTRAINT "research_thread_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_settings" ADD CONSTRAINT "task_settings_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_settings" ADD CONSTRAINT "task_settings_default_bench_id_service_profile_principal_id_fk" FOREIGN KEY ("default_bench_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_thread_id_research_thread_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."research_thread"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_parent_task_id_task_id_fk" FOREIGN KEY ("parent_task_id") REFERENCES "public"."task"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "research_thread_owner_updated_idx" ON "research_thread" USING btree ("owner_user_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "research_thread_scope_idx" ON "research_thread" USING btree ("scope_kind","scope_id");--> statement-breakpoint
CREATE INDEX "task_claim_idx" ON "task" USING btree ("service_profile_id","state","queued_at");--> statement-breakpoint
CREATE INDEX "task_sweep_idx" ON "task" USING btree ("state","lease_expires_at");--> statement-breakpoint
CREATE INDEX "task_thread_idx" ON "task" USING btree ("thread_id");--> statement-breakpoint
CREATE INDEX "task_owner_idx" ON "task" USING btree ("owner_user_id");--> statement-breakpoint
CREATE INDEX "task_parent_idx" ON "task" USING btree ("parent_task_id");