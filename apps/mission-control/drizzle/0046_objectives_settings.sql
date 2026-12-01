CREATE TABLE "user_objectives_setting" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"show" text[] DEFAULT '{}' NOT NULL,
	"priority" text[] DEFAULT '{}' NOT NULL,
	"due" text[] DEFAULT '{}' NOT NULL,
	"source" text[] DEFAULT '{}' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_objectives_setting" ADD CONSTRAINT "user_objectives_setting_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;