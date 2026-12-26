CREATE TABLE "tracker_mapping_seen_value" (
	"mapping_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"value" text NOT NULL,
	"ticket_count" integer NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tracker_mapping_seen_value_mapping_id_kind_value_pk" PRIMARY KEY("mapping_id","kind","value")
);
--> statement-breakpoint
CREATE TABLE "tracker_mapping_stage_value" (
	"mapping_id" uuid NOT NULL,
	"stage" text NOT NULL,
	"source" text NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tracker_mapping" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"provider" text NOT NULL,
	"scope_key" text NOT NULL,
	"priority_field" text,
	"due_date_field" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DROP TABLE "tracker_status_stage" CASCADE;--> statement-breakpoint
ALTER TABLE "tracker_mapping_seen_value" ADD CONSTRAINT "tracker_mapping_seen_value_mapping_id_tracker_mapping_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."tracker_mapping"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_mapping_stage_value" ADD CONSTRAINT "tracker_mapping_stage_value_mapping_id_tracker_mapping_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."tracker_mapping"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_mapping" ADD CONSTRAINT "tracker_mapping_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tracker_mapping_stage_value_idx" ON "tracker_mapping_stage_value" USING btree ("mapping_id","source","value");--> statement-breakpoint
CREATE UNIQUE INDEX "tracker_mapping_workspace_scope_idx" ON "tracker_mapping" USING btree ("workspace_id","scope_key");