CREATE TABLE "mission_note_mark" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"repository" text DEFAULT '' NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text NOT NULL,
	"resumed_at" timestamp with time zone,
	"seen_at" timestamp with time zone,
	CONSTRAINT "mission_note_mark_scope_kind_check" CHECK ("mission_note_mark"."scope_kind" in ('epic', 'initiative'))
);
--> statement-breakpoint
ALTER TABLE "mission_note" ADD COLUMN "received_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "mission_note" SET "received_at" = "written_at";--> statement-breakpoint
ALTER TABLE "mission_note_mark" ADD CONSTRAINT "mission_note_mark_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_note_mark_scope_idx" ON "mission_note_mark" USING btree ("owner_user_id","repository","scope_kind","scope_id");