CREATE TABLE "objective_overlay_orphan" (
	"user_id" uuid NOT NULL,
	"node_id" text NOT NULL,
	"kind" text,
	"title" text,
	"url" text,
	"orphaned_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kept_at" timestamp with time zone,
	CONSTRAINT "objective_overlay_orphan_user_id_node_id_pk" PRIMARY KEY("user_id","node_id"),
	CONSTRAINT "objective_overlay_orphan_kind_check" CHECK ("objective_overlay_orphan"."kind" is null or "objective_overlay_orphan"."kind" in ('initiative', 'epic'))
);
--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ADD CONSTRAINT "objective_overlay_orphan_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;