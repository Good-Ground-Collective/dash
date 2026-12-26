ALTER TABLE "task_settings" DROP CONSTRAINT "task_settings_pkey";--> statement-breakpoint
ALTER TABLE "task_settings" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
DELETE FROM "task_settings" WHERE "default_bench_id" IS NULL;--> statement-breakpoint
UPDATE "task_settings" SET "workspace_id" = "service_profile"."workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "task_settings"."default_bench_id";--> statement-breakpoint
ALTER TABLE "task_settings" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "task_settings" ADD CONSTRAINT "task_settings_owner_user_id_workspace_id_pk" PRIMARY KEY("owner_user_id","workspace_id");--> statement-breakpoint
ALTER TABLE "task_settings" ADD CONSTRAINT "task_settings_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DELETE FROM "task_bench_settings" WHERE ("owner_user_id", "bench_id") NOT IN (SELECT DISTINCT ON ("chosen"."bench_id") "chosen"."owner_user_id", "chosen"."bench_id" FROM "task_bench_settings" AS "chosen" INNER JOIN "service_profile" ON "service_profile"."principal_id" = "chosen"."bench_id" ORDER BY "chosen"."bench_id", ("chosen"."owner_user_id" = "service_profile"."owner_user_id") DESC, "chosen"."updated_at" DESC, "chosen"."owner_user_id");--> statement-breakpoint
ALTER TABLE "task_bench_settings" ADD COLUMN "updated_by" uuid;--> statement-breakpoint
UPDATE "task_bench_settings" SET "updated_by" = "owner_user_id";--> statement-breakpoint
ALTER TABLE "task_bench_settings" DROP CONSTRAINT "task_bench_settings_owner_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "task_bench_settings" DROP CONSTRAINT "task_bench_settings_owner_user_id_bench_id_pk";--> statement-breakpoint
ALTER TABLE "task_bench_settings" DROP COLUMN "owner_user_id";--> statement-breakpoint
ALTER TABLE "task_bench_settings" ADD PRIMARY KEY ("bench_id");--> statement-breakpoint
ALTER TABLE "task_bench_settings" ADD CONSTRAINT "task_bench_settings_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_chat_message" ADD COLUMN "author_user_id" uuid;--> statement-breakpoint
UPDATE "task_chat_message" SET "author_user_id" = "task"."owner_user_id" FROM "task" WHERE "task"."id" = "task_chat_message"."task_id";--> statement-breakpoint
ALTER TABLE "task_chat_message" ADD CONSTRAINT "task_chat_message_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "author_user_id" uuid;--> statement-breakpoint
UPDATE "task" SET "author_user_id" = "owner_user_id";--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
