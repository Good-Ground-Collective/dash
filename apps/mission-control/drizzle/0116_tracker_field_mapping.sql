CREATE TABLE "tracker_field_choice" (
	"connection_id" uuid NOT NULL,
	"scope_node_id" text NOT NULL,
	"kind" text NOT NULL,
	"field_id" text NOT NULL,
	"field_name" text NOT NULL,
	CONSTRAINT "tracker_field_choice_connection_id_scope_node_id_kind_pk" PRIMARY KEY("connection_id","scope_node_id","kind")
);
--> statement-breakpoint
CREATE TABLE "tracker_priority_value" (
	"connection_id" uuid NOT NULL,
	"scope_node_id" text NOT NULL,
	"field_id" text NOT NULL,
	"raw_value" text NOT NULL,
	"default_priority" text,
	"override_priority" text,
	CONSTRAINT "tracker_priority_value_connection_id_scope_node_id_field_id_raw_value_pk" PRIMARY KEY("connection_id","scope_node_id","field_id","raw_value")
);
--> statement-breakpoint
ALTER TABLE "tracker_field_choice" ADD CONSTRAINT "tracker_field_choice_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracker_priority_value" ADD CONSTRAINT "tracker_priority_value_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;