CREATE TABLE "bench_metric_rollup" (
	"service_profile_id" uuid NOT NULL,
	"bucket_start" timestamp with time zone NOT NULL,
	"sample_count" integer NOT NULL,
	"cpu_percent_average" double precision NOT NULL,
	"cpu_percent_maximum" double precision NOT NULL,
	"memory_used_average" double precision NOT NULL,
	"memory_used_maximum" double precision NOT NULL,
	"disk_used_average" double precision NOT NULL,
	"disk_used_maximum" double precision NOT NULL,
	"network_in_average" double precision NOT NULL,
	"network_in_maximum" double precision NOT NULL,
	"network_out_average" double precision NOT NULL,
	"network_out_maximum" double precision NOT NULL,
	CONSTRAINT "bench_metric_rollup_pk" PRIMARY KEY("service_profile_id","bucket_start")
);
--> statement-breakpoint
CREATE TABLE "bench_metric_sample" (
	"service_profile_id" uuid NOT NULL,
	"sampled_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"rolled_up_at" timestamp with time zone,
	"cpu_percent" double precision NOT NULL,
	"memory_used_bytes" bigint NOT NULL,
	"memory_total_bytes" bigint NOT NULL,
	"disks" jsonb NOT NULL,
	"disk_used_bytes" bigint NOT NULL,
	"network_bytes_in" bigint NOT NULL,
	"network_bytes_out" bigint NOT NULL,
	CONSTRAINT "bench_metric_sample_pk" PRIMARY KEY("service_profile_id","sampled_at")
);
--> statement-breakpoint
CREATE TABLE "bench_state" (
	"service_profile_id" uuid PRIMARY KEY NOT NULL,
	"info" jsonb,
	"processes" jsonb,
	"harnesses" jsonb,
	"last_reported_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bench_metric_rollup" ADD CONSTRAINT "bench_metric_rollup_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench_metric_sample" ADD CONSTRAINT "bench_metric_sample_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench_state" ADD CONSTRAINT "bench_state_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bench_metric_rollup_bucket_start_idx" ON "bench_metric_rollup" USING btree ("bucket_start");--> statement-breakpoint
CREATE INDEX "bench_metric_sample_sampled_at_idx" ON "bench_metric_sample" USING btree ("sampled_at");--> statement-breakpoint
CREATE INDEX "bench_metric_sample_unrolled_idx" ON "bench_metric_sample" USING btree ("sampled_at") WHERE "bench_metric_sample"."rolled_up_at" is null;