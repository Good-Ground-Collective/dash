CREATE TABLE "task_bench_settings" (
	"owner_user_id" uuid NOT NULL,
	"bench_id" uuid NOT NULL,
	"task_time_limit_minutes" integer NOT NULL,
	"chat_silence_limit_minutes" integer NOT NULL,
	"chat_idle_timeout_minutes" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "task_bench_settings_owner_user_id_bench_id_pk" PRIMARY KEY("owner_user_id","bench_id"),
	CONSTRAINT "task_bench_settings_task_time_check" CHECK ("task_bench_settings"."task_time_limit_minutes" between 5 and 480),
	CONSTRAINT "task_bench_settings_chat_silence_check" CHECK ("task_bench_settings"."chat_silence_limit_minutes" between 5 and 480),
	CONSTRAINT "task_bench_settings_chat_idle_check" CHECK ("task_bench_settings"."chat_idle_timeout_minutes" between 1 and 120)
);
--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "last_progress_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "task_bench_settings" ADD CONSTRAINT "task_bench_settings_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_bench_settings" ADD CONSTRAINT "task_bench_settings_bench_id_service_profile_principal_id_fk" FOREIGN KEY ("bench_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;