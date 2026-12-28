ALTER TABLE "connection_repository" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_github_project_follow" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_jira_follow" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_projects_token" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "connection_rate_limit_pause" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_check_rollup" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_check" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_workflow_run" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_assignment" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_issue" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_pull_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_release" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_repo" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_review_bot_review" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_review_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_sync" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "major_break_decision" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_connection_review_bots" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "github_sync_request" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "ticket_link_rule" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mention_sync" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "mention_verdict" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_ticket_dependency" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_activity" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_detail" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_epic" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_initiative" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_placement" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_sync" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "objective_ticket" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "connection_repository_workspace" ON "connection_repository" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "connection_repository"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "connection_github_project_follow_workspace" ON "connection_github_project_follow" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "connection_github_project_follow"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "connection_jira_follow_workspace" ON "connection_jira_follow" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "connection_jira_follow"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "connection_projects_token_workspace" ON "connection_projects_token" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "connection_projects_token"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "connection_rate_limit_pause_workspace" ON "connection_rate_limit_pause" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "connection_rate_limit_pause"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_assignment_workspace" ON "github_assignment" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_assignment"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_check_rollup_workspace" ON "github_check_rollup" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_check_rollup"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_check_workspace" ON "github_check" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_check"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_issue_workspace" ON "github_issue" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_issue"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_pull_request_workspace" ON "github_pull_request" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_pull_request"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_release_workspace" ON "github_release" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_release"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_repo_workspace" ON "github_repo" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_repo"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_review_bot_review_workspace" ON "github_review_bot_review" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_review_bot_review"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_review_request_workspace" ON "github_review_request" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_review_request"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_sync_workspace" ON "github_sync" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_sync"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_workflow_run_workspace" ON "github_workflow_run" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_workflow_run"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "major_break_decision_workspace" ON "major_break_decision" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "major_break_decision"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_connection_review_bots_workspace" ON "github_connection_review_bots" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_connection_review_bots"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "github_sync_request_workspace" ON "github_sync_request" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "github_sync_request"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "ticket_link_rule_workspace" ON "ticket_link_rule" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "ticket_link_rule"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "mention_sync_workspace" ON "mention_sync" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "mention_sync"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "mention_verdict_workspace" ON "mention_verdict" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "mention" p WHERE p."id" = "mention_verdict"."mention_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_ticket_dependency_workspace" ON "objective_ticket_dependency" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_ticket_dependency"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_activity_workspace" ON "objective_activity" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_activity"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_detail_workspace" ON "objective_detail" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_detail"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_epic_workspace" ON "objective_epic" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_epic"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_initiative_workspace" ON "objective_initiative" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_initiative"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_placement_workspace" ON "objective_placement" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_placement"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_sync_workspace" ON "objective_sync" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_sync"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
CREATE POLICY "objective_ticket_workspace" ON "objective_ticket" AS PERMISSIVE FOR ALL TO public USING (EXISTS (SELECT 1 FROM "connection" p WHERE p."id" = "objective_ticket"."connection_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));