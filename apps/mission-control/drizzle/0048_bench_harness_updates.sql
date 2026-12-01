CREATE TABLE "bench_command" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"service_profile_id" uuid NOT NULL,
	"harness_id" text NOT NULL,
	"requested_by_user_id" uuid NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claimed_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"exit_status" integer,
	"output_tail" text,
	"version_after" text,
	CONSTRAINT "bench_command_status_check" CHECK ("bench_command"."status" in ('pending', 'running', 'succeeded', 'failed', 'deferred'))
);
--> statement-breakpoint
ALTER TABLE "bench_command" ADD CONSTRAINT "bench_command_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench_command" ADD CONSTRAINT "bench_command_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "bench_command_unfinished_idx" ON "bench_command" USING btree ("service_profile_id","harness_id") WHERE "bench_command"."status" in ('pending', 'running');--> statement-breakpoint
CREATE INDEX "bench_command_requested_idx" ON "bench_command" USING btree ("service_profile_id","requested_at");