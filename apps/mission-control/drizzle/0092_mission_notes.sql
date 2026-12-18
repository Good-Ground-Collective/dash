CREATE TABLE "mission_note" (
	"id" uuid PRIMARY KEY NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"reported_by" uuid,
	"repository" text DEFAULT '' NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text NOT NULL,
	"ticket_ref" text,
	"kind" text NOT NULL,
	"fields" jsonb NOT NULL,
	"author" jsonb NOT NULL,
	"replaced_by" uuid,
	"question_id" uuid,
	"question_index" integer,
	"written_at" timestamp with time zone NOT NULL,
	"edited_at" timestamp with time zone,
	CONSTRAINT "mission_note_scope_kind_check" CHECK ("mission_note"."scope_kind" in ('epic', 'initiative')),
	CONSTRAINT "mission_note_kind_check" CHECK ("mission_note"."kind" in ('decision', 'problem', 'observation', 'handoff'))
);
--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_reported_by_service_profile_principal_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."service_profile"("principal_id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_replaced_by_mission_note_id_fk" FOREIGN KEY ("replaced_by") REFERENCES "public"."mission_note"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mission_note_scope_idx" ON "mission_note" USING btree ("owner_user_id","repository","scope_kind","scope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mission_note_current_handoff_idx" ON "mission_note" USING btree ("owner_user_id","repository","scope_kind","scope_id") WHERE "mission_note"."kind" = 'handoff' and "mission_note"."replaced_by" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_note_question_idx" ON "mission_note" USING btree ("question_id","question_index") WHERE "mission_note"."question_id" is not null;--> statement-breakpoint
CREATE INDEX "mission_note_reported_by_idx" ON "mission_note" USING btree ("reported_by");