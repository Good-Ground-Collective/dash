CREATE TABLE "agent_question" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reported_by" uuid NOT NULL,
	"session_id" text NOT NULL,
	"agent_id" text,
	"needs_you_item_id" uuid,
	"message" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"answer" jsonb,
	"answered_in" text,
	"answered_by_user_id" uuid,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"answered_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	CONSTRAINT "agent_question_status_check" CHECK ("agent_question"."status" in ('open', 'answered', 'delivered', 'withdrawn', 'cancelled')),
	CONSTRAINT "agent_question_answered_in_check" CHECK ("agent_question"."answered_in" in ('dash', 'terminal'))
);
--> statement-breakpoint
ALTER TABLE "agent_question" ADD CONSTRAINT "agent_question_reported_by_service_profile_principal_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_question" ADD CONSTRAINT "agent_question_needs_you_item_id_needs_you_item_id_fk" FOREIGN KEY ("needs_you_item_id") REFERENCES "public"."needs_you_item"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_question" ADD CONSTRAINT "agent_question_answered_by_user_id_user_id_fk" FOREIGN KEY ("answered_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_question_pending_idx" ON "agent_question" USING btree ("reported_by","status","opened_at") WHERE "agent_question"."status" in ('open', 'answered');