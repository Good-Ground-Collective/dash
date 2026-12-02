CREATE TABLE "mention_sync" (
	"connection_id" uuid PRIMARY KEY NOT NULL,
	"last_attempted_at" timestamp with time zone NOT NULL,
	"last_synced_at" timestamp with time zone,
	"last_error" text,
	"truncated" boolean,
	"window_started_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "mention" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"url" text NOT NULL,
	"kind" text NOT NULL,
	"author_handle" text NOT NULL,
	"author_name" text NOT NULL,
	"author_account_type" text,
	"text" text NOT NULL,
	"subject" text NOT NULL,
	"mentioned_at" timestamp with time zone NOT NULL,
	"collected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"classified_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "mention_sync" ADD CONSTRAINT "mention_sync_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mention" ADD CONSTRAINT "mention_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mention" ADD CONSTRAINT "mention_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mention_user_provider_external_id_idx" ON "mention" USING btree ("user_id","provider","external_id");--> statement-breakpoint
CREATE INDEX "mention_user_mentioned_at_idx" ON "mention" USING btree ("user_id","mentioned_at");