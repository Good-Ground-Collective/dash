CREATE TABLE "bench_config" (
	"principal_id" uuid PRIMARY KEY NOT NULL,
	"os" text,
	"watch_added" text[] DEFAULT '{}'::text[] NOT NULL,
	"watch_removed" text[] DEFAULT '{}'::text[] NOT NULL,
	"sampling_interval_seconds" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bench_config_sampling_interval_check" CHECK ("bench_config"."sampling_interval_seconds" is null or "bench_config"."sampling_interval_seconds" between 1 and 3600)
);
--> statement-breakpoint
ALTER TABLE "bench_config" ADD CONSTRAINT "bench_config_principal_id_service_profile_principal_id_fk" FOREIGN KEY ("principal_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;