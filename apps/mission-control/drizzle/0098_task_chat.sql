CREATE TABLE "task_chat_message" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"text" text NOT NULL,
	"image_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"acked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "task_transcript_entry" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_id" uuid NOT NULL,
	"seq" integer NOT NULL,
	"claim_id" uuid,
	"bench_seq" integer,
	"role" text NOT NULL,
	"text" text NOT NULL,
	"tool_name" text,
	"image_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_transcript_entry_task_seq_unique" UNIQUE("task_id","seq"),
	CONSTRAINT "task_transcript_entry_task_claim_bench_seq_unique" UNIQUE("task_id","claim_id","bench_seq"),
	CONSTRAINT "task_transcript_entry_role_check" CHECK ("task_transcript_entry"."role" in ('owner', 'agent', 'tool'))
);
--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_state_check";--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "interrupt_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "resumable_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_chat_message" ADD CONSTRAINT "task_chat_message_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_transcript_entry" ADD CONSTRAINT "task_transcript_entry_task_id_task_id_fk" FOREIGN KEY ("task_id") REFERENCES "public"."task"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_chat_message_pending_idx" ON "task_chat_message" USING btree ("task_id","acked_at","created_at");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_state_check" CHECK ("task"."state" in ('queued', 'running', 'waiting_on_you', 'resumable', 'done', 'failed', 'cancelled'));