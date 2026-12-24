CREATE TABLE "objective_ticket_dependency" (
	"connection_id" uuid NOT NULL,
	"ticket_node_id" text NOT NULL,
	"blocked_by_node_id" text NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	CONSTRAINT "objective_ticket_dependency_connection_id_ticket_node_id_blocked_by_node_id_pk" PRIMARY KEY("connection_id","ticket_node_id","blocked_by_node_id")
);
--> statement-breakpoint
ALTER TABLE "objective_ticket_dependency" ADD CONSTRAINT "objective_ticket_dependency_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;