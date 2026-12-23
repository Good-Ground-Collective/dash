CREATE TABLE "agent_github_app" (
	"agent_profile_id" uuid PRIMARY KEY NOT NULL,
	"app_id" text NOT NULL,
	"slug" text NOT NULL,
	"installation_id" text NOT NULL,
	"sealed_private_key" text NOT NULL,
	"bot_login" text NOT NULL,
	"bot_user_id" bigint,
	"checked_at" timestamp with time zone NOT NULL,
	"broken_at" timestamp with time zone,
	"broken_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "agent_github_app" ADD CONSTRAINT "agent_github_app_agent_profile_id_agent_profile_id_fk" FOREIGN KEY ("agent_profile_id") REFERENCES "public"."agent_profile"("id") ON DELETE cascade ON UPDATE no action;