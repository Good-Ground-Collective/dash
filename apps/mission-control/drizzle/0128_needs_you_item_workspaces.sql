ALTER TABLE "needs_you_item" DROP CONSTRAINT "needs_you_item_subject_check";--> statement-breakpoint
ALTER TABLE "needs_you_item" DROP CONSTRAINT "needs_you_item_connection_id_connection_id_fk";--> statement-breakpoint
ALTER TABLE "needs_you_item" DROP CONSTRAINT "needs_you_item_artifact_id_artifact_id_fk";--> statement-breakpoint
DROP INDEX "needs_you_item_open_mention_idx";--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
WITH "founded" AS (
	INSERT INTO "workspace" ("id", "name")
	SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
	WHERE EXISTS (SELECT 1 FROM "needs_you_item") AND NOT EXISTS (SELECT 1 FROM "workspace")
	RETURNING "id"
)
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT "founded"."id", "user"."id", CASE WHEN row_number() OVER (ORDER BY "user"."created_at", "user"."id") = 1 THEN 'owner' ELSE 'member' END
FROM "founded", "user"
WHERE "user"."kind" = 'user';--> statement-breakpoint
UPDATE "needs_you_item" SET "workspace_id" = COALESCE(
	CASE
		WHEN "kind" IN ('needs_input', 'stopped_responding') THEN COALESCE(
			(SELECT "workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "needs_you_item"."reported_by"),
			(
				SELECT "workspace_id" FROM "agent_session"
				WHERE "agent_session"."reported_by" = "needs_you_item"."reported_by" AND "agent_session"."session_id" = "needs_you_item"."session_id"
				ORDER BY "agent_id" <> '', "started_at", "agent_id"
				LIMIT 1
			)
		)
		WHEN "kind" IN ('major_break', 'jira_due_issue') THEN (SELECT "workspace_id" FROM "connection" WHERE "connection"."id" = "needs_you_item"."connection_id")
		WHEN "kind" = 'artifact_to_look_at' THEN (SELECT "workspace_id" FROM "artifact" WHERE "artifact"."id" = "needs_you_item"."artifact_id")
		WHEN "kind" = 'mention' THEN COALESCE(
			(
				SELECT "mention"."workspace_id" FROM "mention"
				INNER JOIN "workspace" ON "workspace"."id" = "mention"."workspace_id"
				WHERE "mention"."user_id" = "needs_you_item"."owner_user_id" AND "mention"."provider" = "needs_you_item"."mention_provider" AND "mention"."external_id" = "needs_you_item"."mention_external_id"
				ORDER BY EXISTS (
					SELECT 1 FROM "workspace_member"
					WHERE "workspace_member"."workspace_id" = "workspace"."id" AND "workspace_member"."user_id" = "needs_you_item"."owner_user_id"
				) DESC, "workspace"."id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "workspace"."created_at", "workspace"."id"
				LIMIT 1
			),
			(
				SELECT "workspace"."id" FROM "workspace_member"
				INNER JOIN "workspace" ON "workspace"."id" = "workspace_member"."workspace_id"
				WHERE "workspace_member"."user_id" = "needs_you_item"."owner_user_id"
				ORDER BY "workspace"."id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "workspace"."created_at", "workspace"."id"
				LIMIT 1
			)
		)
	END,
	(
		SELECT "id" FROM "workspace"
		ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
		LIMIT 1
	)
);--> statement-breakpoint
ALTER TABLE "needs_you_item" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact" ADD CONSTRAINT "artifact_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_connection_workspace_fk" FOREIGN KEY ("connection_id","workspace_id") REFERENCES "public"."connection"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_artifact_workspace_fk" FOREIGN KEY ("artifact_id","workspace_id") REFERENCES "public"."artifact"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "needs_you_item_workspace_kind_resolved_idx" ON "needs_you_item" USING btree ("workspace_id","kind","resolved_at");--> statement-breakpoint
CREATE UNIQUE INDEX "needs_you_item_open_mention_idx" ON "needs_you_item" USING btree ("workspace_id","owner_user_id","mention_provider","mention_external_id") WHERE "needs_you_item"."resolved_at" is null and "needs_you_item"."kind" = 'mention';--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_subject_check" CHECK ("needs_you_item"."workspace_id" is not null and (("needs_you_item"."kind" = 'orphaned_objective' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."node_id" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null and "needs_you_item"."artifact_id" is null) or ("needs_you_item"."kind" = 'jira_due_issue' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."connection_id" is not null and "needs_you_item"."issue_key" is not null and "needs_you_item"."issue_summary" is not null and "needs_you_item"."issue_url" is not null and "needs_you_item"."issue_due_date" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null and "needs_you_item"."artifact_id" is null) or ("needs_you_item"."kind" = 'major_break' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."connection_id" is not null and "needs_you_item"."break_repository" is not null and "needs_you_item"."break_workflow" is not null and "needs_you_item"."break_branch" is not null and "needs_you_item"."break_run_number" is not null and "needs_you_item"."break_run_url" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null and "needs_you_item"."artifact_id" is null) or ("needs_you_item"."kind" in ('needs_input', 'stopped_responding') and "needs_you_item"."reported_by" is not null and "needs_you_item"."session_id" is not null and "needs_you_item"."owner_user_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null and "needs_you_item"."artifact_id" is null) or ("needs_you_item"."kind" = 'mention' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."mention_provider" is not null and "needs_you_item"."mention_external_id" is not null and "needs_you_item"."mention_author" is not null and "needs_you_item"."mention_excerpt" is not null and "needs_you_item"."mention_url" is not null and "needs_you_item"."mention_subject" is not null and "needs_you_item"."mention_urgency" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."artifact_id" is null) or ("needs_you_item"."kind" = 'artifact_to_look_at' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."artifact_id" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null and "needs_you_item"."connection_id" is null and "needs_you_item"."issue_key" is null and "needs_you_item"."break_repository" is null and "needs_you_item"."break_workflow" is null and "needs_you_item"."break_branch" is null and "needs_you_item"."break_run_number" is null and "needs_you_item"."break_run_url" is null and "needs_you_item"."mention_provider" is null and "needs_you_item"."mention_external_id" is null and "needs_you_item"."mention_author" is null and "needs_you_item"."mention_excerpt" is null and "needs_you_item"."mention_url" is null and "needs_you_item"."mention_subject" is null and "needs_you_item"."mention_urgency" is null)));