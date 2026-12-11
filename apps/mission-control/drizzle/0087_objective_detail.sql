CREATE TABLE "objective_detail" (
	"connection_id" uuid NOT NULL,
	"node_id" text NOT NULL,
	"level" text NOT NULL,
	"description" text,
	"engineer_name" text,
	"engineer_avatar_url" text,
	"engineer_source" text,
	"engineer_inherited" boolean,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "objective_detail_connection_id_node_id_pk" PRIMARY KEY("connection_id","node_id")
);
--> statement-breakpoint
ALTER TABLE "objective_detail" ADD CONSTRAINT "objective_detail_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;