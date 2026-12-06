CREATE TABLE "mission_stop" (
	"id" uuid PRIMARY KEY NOT NULL,
	"session_id" text NOT NULL,
	"reported_by" uuid NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"repository" text DEFAULT '' NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text NOT NULL,
	"message" jsonb NOT NULL,
	"requested_at" timestamp with time zone NOT NULL,
	"delivered_at" timestamp with time zone,
	CONSTRAINT "mission_stop_scope_kind_check" CHECK ("mission_stop"."scope_kind" in ('epic', 'initiative'))
);
--> statement-breakpoint
ALTER TABLE "mission_stop" ADD CONSTRAINT "mission_stop_reported_by_service_profile_principal_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_stop" ADD CONSTRAINT "mission_stop_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_stop_pending_idx" ON "mission_stop" USING btree ("reported_by","session_id") WHERE "mission_stop"."delivered_at" is null;--> statement-breakpoint
CREATE INDEX "mission_stop_session_idx" ON "mission_stop" USING btree ("reported_by","session_id","requested_at");--> statement-breakpoint
CREATE INDEX "mission_stop_requested_by_idx" ON "mission_stop" USING btree ("requested_by_user_id");