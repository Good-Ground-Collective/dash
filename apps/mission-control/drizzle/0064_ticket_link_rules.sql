CREATE TABLE "ticket_link_rule" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"connection_id" uuid NOT NULL,
	"prefix" text NOT NULL,
	"url_template" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ticket_link_rule_connection_prefix_unique" UNIQUE("connection_id","prefix")
);
--> statement-breakpoint
ALTER TABLE "ticket_link_rule" ADD CONSTRAINT "ticket_link_rule_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;