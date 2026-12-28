ALTER TABLE "agent_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_heartbeat" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_session_usage" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_session" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "needs_you_item" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "artifact" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "service_profile" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "install_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jira_site_webhook" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mission_note_mark" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mission_note_resume" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mission_note" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mention" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mission_status" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_overlay" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "tracker_mapping" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "review_pick_set" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "review_pick_trigger" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "research_thread" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_invite" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "review_pick_trigger_workspace_id_idx" ON "review_pick_trigger" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "task_settings_workspace_id_idx" ON "task_settings" USING btree ("workspace_id");--> statement-breakpoint
CREATE POLICY "agent_profile_workspace" ON "agent_profile" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "agent_heartbeat_workspace" ON "agent_heartbeat" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "agent_session_usage_workspace" ON "agent_session_usage" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "agent_session_workspace" ON "agent_session" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "needs_you_item_workspace" ON "needs_you_item" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "artifact_workspace" ON "artifact" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "service_profile_workspace" ON "service_profile" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "connection_workspace" ON "connection" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "connection_github_guest_credential_workspace" ON "connection_github_guest_credential" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "install_request_workspace" ON "install_request" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "jira_site_webhook_workspace" ON "jira_site_webhook" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "connection_jira_credential_workspace" ON "connection_jira_credential" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "github_pull_review_submission_workspace" ON "github_pull_review_submission" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mission_note_mark_workspace" ON "mission_note_mark" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mission_note_resume_workspace" ON "mission_note_resume" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mission_note_workspace" ON "mission_note" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mention_workspace" ON "mention" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "mission_status_workspace" ON "mission_status" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "objective_overlay_orphan_workspace" ON "objective_overlay_orphan" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "objective_overlay_workspace" ON "objective_overlay" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tracker_mapping_workspace" ON "tracker_mapping" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "review_pick_set_workspace" ON "review_pick_set" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "review_pick_trigger_workspace" ON "review_pick_trigger" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "research_thread_workspace" ON "research_thread" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "task_settings_workspace" ON "task_settings" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "workspace_invite_workspace" ON "workspace_invite" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);