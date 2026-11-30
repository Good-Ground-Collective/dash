CREATE TABLE "agent_session_usage" (
	"reported_by" uuid NOT NULL,
	"session_id" text NOT NULL,
	"measure" text NOT NULL,
	"model" text DEFAULT '' NOT NULL,
	"series" text NOT NULL,
	"start_time_unix_nano" bigint NOT NULL,
	"time_unix_nano" bigint NOT NULL,
	"value" double precision NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_session_usage_pk" PRIMARY KEY("reported_by","session_id","measure","model","series","start_time_unix_nano")
);
--> statement-breakpoint
ALTER TABLE "agent_session_usage" ADD CONSTRAINT "agent_session_usage_reported_by_user_id_fk" FOREIGN KEY ("reported_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_session_usage_updated_at_idx" ON "agent_session_usage" USING btree ("updated_at");