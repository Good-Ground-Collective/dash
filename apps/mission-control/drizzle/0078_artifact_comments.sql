CREATE TABLE "artifact_comment" (
	"id" uuid PRIMARY KEY NOT NULL,
	"artifact_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"variant_key" text,
	"author_user_id" uuid NOT NULL,
	"body" text NOT NULL,
	"anchor" jsonb,
	"number" integer NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"addressed_in_version" integer,
	"delivered_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_comment_artifact_number_unique" UNIQUE("artifact_id","number"),
	CONSTRAINT "artifact_comment_status_check" CHECK ("artifact_comment"."status" in ('open', 'addressed', 'resolved')),
	CONSTRAINT "artifact_comment_body_check" CHECK (char_length("artifact_comment"."body") between 1 and 4000)
);
--> statement-breakpoint
ALTER TABLE "artifact_comment" ADD CONSTRAINT "artifact_comment_artifact_id_artifact_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact_comment" ADD CONSTRAINT "artifact_comment_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artifact_comment_author_idx" ON "artifact_comment" USING btree ("author_user_id");