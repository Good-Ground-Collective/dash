ALTER TABLE "agent_github_app" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_profile_bench" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "claude_token_loan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact_comment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact_object" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact_question" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact_render" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact_version" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "apikey" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bench_command" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bench_config" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bench_metric_rollup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bench_state" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mission_stop" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tracker_mapping_priority_value" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tracker_mapping_seen_value" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tracker_mapping_stage_value" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_question" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_bench_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_chat_message" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_image" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "agent_github_app_workspace" ON "agent_github_app" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "agent_profile" p WHERE p."id" = "agent_github_app"."agent_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "agent_profile_bench_workspace" ON "agent_profile_bench" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "agent_profile" p WHERE p."id" = "agent_profile_bench"."agent_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "claude_token_loan_workspace" ON "claude_token_loan" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "agent_profile" p WHERE p."id" = "claude_token_loan"."agent_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "artifact_comment_workspace" ON "artifact_comment" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "artifact" p WHERE p."id" = "artifact_comment"."artifact_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "artifact_object_workspace" ON "artifact_object" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "artifact_object"."service_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "artifact_question_workspace" ON "artifact_question" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "artifact" p WHERE p."id" = "artifact_question"."artifact_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "artifact_render_workspace" ON "artifact_render" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "artifact_version" p WHERE p."id" = "artifact_render"."version_id"));--> statement-breakpoint
CREATE POLICY "artifact_version_workspace" ON "artifact_version" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "artifact" p WHERE p."id" = "artifact_version"."artifact_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "apikey_workspace" ON "apikey" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "apikey"."reference_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "bench_command_workspace" ON "bench_command" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "bench_command"."service_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "bench_config_workspace" ON "bench_config" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "bench_config"."principal_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "bench_metric_rollup_workspace" ON "bench_metric_rollup" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "bench_metric_rollup"."service_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "bench_state_workspace" ON "bench_state" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "bench_state"."service_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "mission_stop_workspace" ON "mission_stop" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "mission_stop"."reported_by" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "tracker_mapping_priority_value_workspace" ON "tracker_mapping_priority_value" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "tracker_mapping" p WHERE p."id" = "tracker_mapping_priority_value"."mapping_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "tracker_mapping_seen_value_workspace" ON "tracker_mapping_seen_value" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "tracker_mapping" p WHERE p."id" = "tracker_mapping_seen_value"."mapping_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "tracker_mapping_stage_value_workspace" ON "tracker_mapping_stage_value" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "tracker_mapping" p WHERE p."id" = "tracker_mapping_stage_value"."mapping_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "agent_question_workspace" ON "agent_question" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "agent_question"."reported_by" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "task_bench_settings_workspace" ON "task_bench_settings" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "task_bench_settings"."bench_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "task_chat_message_workspace" ON "task_chat_message" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "task" p WHERE p."id" = "task_chat_message"."task_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "task_image_workspace" ON "task_image" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "task" p WHERE p."id" = "task_image"."task_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));