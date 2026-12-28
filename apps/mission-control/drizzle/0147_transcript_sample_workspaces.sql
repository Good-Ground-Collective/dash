ALTER TABLE "task_transcript_entry" DROP CONSTRAINT "task_transcript_entry_task_id_task_id_fk";--> statement-breakpoint
ALTER TABLE "bench_metric_sample" DROP CONSTRAINT "bench_metric_sample_service_profile_id_service_profile_principal_id_fk";--> statement-breakpoint
ALTER TABLE "task_transcript_entry" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "bench_metric_sample" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "task_transcript_entry" SET "workspace_id" = "task"."workspace_id" FROM "task" WHERE "task"."id" = "task_transcript_entry"."task_id";--> statement-breakpoint
UPDATE "bench_metric_sample" SET "workspace_id" = "service_profile"."workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "bench_metric_sample"."service_profile_id";--> statement-breakpoint
ALTER TABLE "task_transcript_entry" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "bench_metric_sample" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "service_profile" ADD CONSTRAINT "service_profile_principal_id_workspace_id_unique" UNIQUE("principal_id","workspace_id");--> statement-breakpoint
ALTER TABLE "task_transcript_entry" ADD CONSTRAINT "task_transcript_entry_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench_metric_sample" ADD CONSTRAINT "bench_metric_sample_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_transcript_entry" ADD CONSTRAINT "task_transcript_entry_task_workspace_fk" FOREIGN KEY ("task_id","workspace_id") REFERENCES "public"."task"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench_metric_sample" ADD CONSTRAINT "bench_metric_sample_service_profile_workspace_fk" FOREIGN KEY ("service_profile_id","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_transcript_entry_workspace_task_seq_idx" ON "task_transcript_entry" USING btree ("workspace_id","task_id","seq");--> statement-breakpoint
CREATE INDEX "bench_metric_sample_workspace_bench_sampled_idx" ON "bench_metric_sample" USING btree ("workspace_id","service_profile_id","sampled_at");--> statement-breakpoint
ALTER TABLE "task_transcript_entry" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bench_metric_sample" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "task_transcript_entry_workspace" ON "task_transcript_entry" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "bench_metric_sample_workspace" ON "bench_metric_sample" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);