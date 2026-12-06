CREATE TABLE "mission_status" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" uuid NOT NULL,
	"reported_by" uuid NOT NULL,
	"repository" text DEFAULT '' NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text NOT NULL,
	"session_id" text NOT NULL,
	"harness" text NOT NULL,
	"message" jsonb NOT NULL,
	"emitted_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mission_status_scope_kind_check" CHECK ("mission_status"."scope_kind" in ('epic', 'initiative'))
);
--> statement-breakpoint
ALTER TABLE "mission_status" ADD CONSTRAINT "mission_status_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_status" ADD CONSTRAINT "mission_status_reported_by_service_profile_principal_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_status_scope_idx" ON "mission_status" USING btree ("owner_user_id","repository","scope_kind","scope_id");--> statement-breakpoint
CREATE INDEX "mission_status_reported_by_idx" ON "mission_status" USING btree ("reported_by");