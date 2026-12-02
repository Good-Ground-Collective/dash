CREATE TABLE "tracker_status_stage" (
	"connection_id" uuid NOT NULL,
	"scope_node_id" text NOT NULL,
	"status_name" text NOT NULL,
	"default_stage" text NOT NULL,
	"override_stage" text,
	CONSTRAINT "tracker_status_stage_connection_id_scope_node_id_status_name_pk" PRIMARY KEY("connection_id","scope_node_id","status_name")
);
--> statement-breakpoint
ALTER TABLE "objective_placement" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tracker_status_stage" ADD CONSTRAINT "tracker_status_stage_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;