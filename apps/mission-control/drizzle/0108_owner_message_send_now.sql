ALTER TABLE "task_chat_message" ADD COLUMN "send_now" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "task_chat_message" ADD COLUMN "served_at" timestamp with time zone;