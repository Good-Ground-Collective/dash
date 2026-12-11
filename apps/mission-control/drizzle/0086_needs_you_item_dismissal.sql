CREATE TABLE "needs_you_item_dismissal" (
	"user_id" uuid NOT NULL,
	"item_id" uuid NOT NULL,
	"dismissed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "needs_you_item_dismissal_user_id_item_id_pk" PRIMARY KEY("user_id","item_id")
);
--> statement-breakpoint
ALTER TABLE "needs_you_item_dismissal" ADD CONSTRAINT "needs_you_item_dismissal_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "needs_you_item_dismissal" ADD CONSTRAINT "needs_you_item_dismissal_item_id_needs_you_item_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."needs_you_item"("id") ON DELETE cascade ON UPDATE no action;