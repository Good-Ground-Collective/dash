ALTER TABLE "artifact" DROP CONSTRAINT "artifact_service_profile_id_service_profile_principal_id_fk";--> statement-breakpoint
ALTER TABLE "jira_site_webhook" DROP CONSTRAINT "jira_site_webhook_registered_by_connection_id_fk";--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" DROP CONSTRAINT "github_pull_review_submission_connection_id_connection_id_fk";--> statement-breakpoint
ALTER TABLE "mission_note" DROP CONSTRAINT "mission_note_reported_by_service_profile_principal_id_fk";--> statement-breakpoint
ALTER TABLE "mission_note" DROP CONSTRAINT "mission_note_replaced_by_mission_note_id_fk";--> statement-breakpoint
ALTER TABLE "mission_status" DROP CONSTRAINT "mission_status_reported_by_service_profile_principal_id_fk";--> statement-breakpoint
ALTER TABLE "task_settings" DROP CONSTRAINT "task_settings_default_bench_id_service_profile_principal_id_fk";--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_parent_task_id_task_id_fk";--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_service_profile_id_service_profile_principal_id_fk";--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_agent_profile_id_agent_profile_id_fk";--> statement-breakpoint
ALTER TABLE "agent_profile" ADD CONSTRAINT "agent_profile_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "artifact" AS c
	INNER JOIN "service_profile" AS p ON p."principal_id" = c."service_profile_id"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of artifact.service_profile_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "artifact" ADD CONSTRAINT "artifact_service_profile_id_workspace_fk" FOREIGN KEY ("service_profile_id","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "jira_site_webhook" AS c
	INNER JOIN "connection" AS p ON p."id" = c."registered_by"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of jira_site_webhook.registered_by cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "jira_site_webhook" ADD CONSTRAINT "jira_site_webhook_registered_by_workspace_fk" FOREIGN KEY ("registered_by","workspace_id") REFERENCES "public"."connection"("id","workspace_id") ON DELETE set null ("registered_by") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "github_pull_review_submission" AS c
	INNER JOIN "connection" AS p ON p."id" = c."connection_id"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of github_pull_review_submission.connection_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ADD CONSTRAINT "github_pull_review_submission_connection_id_workspace_fk" FOREIGN KEY ("connection_id","workspace_id") REFERENCES "public"."connection"("id","workspace_id") ON DELETE set null ("connection_id") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "mission_note" AS c
	INNER JOIN "service_profile" AS p ON p."principal_id" = c."reported_by"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of mission_note.reported_by cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_reported_by_workspace_fk" FOREIGN KEY ("reported_by","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE set null ("reported_by") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "mission_note" AS c
	INNER JOIN "mission_note" AS p ON p."id" = c."replaced_by"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of mission_note.replaced_by cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_replaced_by_workspace_fk" FOREIGN KEY ("replaced_by","workspace_id") REFERENCES "public"."mission_note"("id","workspace_id") ON DELETE set null ("replaced_by") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "mission_status" AS c
	INNER JOIN "service_profile" AS p ON p."principal_id" = c."reported_by"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of mission_status.reported_by cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "mission_status" ADD CONSTRAINT "mission_status_reported_by_workspace_fk" FOREIGN KEY ("reported_by","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "task_settings" AS c
	INNER JOIN "service_profile" AS p ON p."principal_id" = c."default_bench_id"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of task_settings.default_bench_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "task_settings" ADD CONSTRAINT "task_settings_default_bench_id_workspace_fk" FOREIGN KEY ("default_bench_id","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE set null ("default_bench_id") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "task" AS c
	INNER JOIN "task" AS p ON p."id" = c."parent_task_id"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of task.parent_task_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_parent_task_id_workspace_fk" FOREIGN KEY ("parent_task_id","workspace_id") REFERENCES "public"."task"("id","workspace_id") ON DELETE set null ("parent_task_id") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "task" AS c
	INNER JOIN "service_profile" AS p ON p."principal_id" = c."service_profile_id"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of task.service_profile_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_service_profile_id_workspace_fk" FOREIGN KEY ("service_profile_id","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE set null ("service_profile_id") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "task" AS c
	INNER JOIN "agent_profile" AS p ON p."id" = c."agent_profile_id"
	WHERE p."workspace_id" <> c."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of task.agent_profile_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_agent_profile_id_workspace_fk" FOREIGN KEY ("agent_profile_id","workspace_id") REFERENCES "public"."agent_profile"("id","workspace_id") ON DELETE set null ("agent_profile_id") ON UPDATE no action;--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "agent_profile_bench" AS c
	INNER JOIN "agent_profile" AS a ON a."id" = c."agent_profile_id"
	INNER JOIN "service_profile" AS p ON p."principal_id" = c."bench_id"
	WHERE p."workspace_id" <> a."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of agent_profile_bench.bench_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER POLICY "agent_profile_bench_workspace" ON "agent_profile_bench" TO public USING (EXISTS (SELECT 1 FROM "agent_profile" p WHERE p."id" = "agent_profile_bench"."agent_profile_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) AND EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "agent_profile_bench"."bench_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid));--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "artifact_question" AS c
	INNER JOIN "artifact" AS a ON a."id" = c."artifact_id"
	INNER JOIN "agent_question" AS q ON q."id" = c."question_id"
	INNER JOIN "service_profile" AS p ON p."principal_id" = q."reported_by"
	WHERE p."workspace_id" <> a."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of artifact_question.question_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER POLICY "artifact_question_workspace" ON "artifact_question" TO public USING (EXISTS (SELECT 1 FROM "artifact" p WHERE p."id" = "artifact_question"."artifact_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) AND EXISTS (SELECT 1 FROM "agent_question" p WHERE p."id" = "artifact_question"."question_id"));--> statement-breakpoint
DO $$
DECLARE
	"crossing" integer;
BEGIN
	SELECT count(*) INTO "crossing" FROM "agent_question" AS c
	INNER JOIN "service_profile" AS a ON a."principal_id" = c."reported_by"
	INNER JOIN "needs_you_item" AS p ON p."id" = c."needs_you_item_id"
	WHERE p."workspace_id" <> a."workspace_id";
	IF "crossing" > 0 THEN
		RAISE EXCEPTION '% rows of agent_question.needs_you_item_id cross workspaces. Fix those rows, then run the upgrade again.', "crossing";
	END IF;
END $$;--> statement-breakpoint
ALTER POLICY "agent_question_workspace" ON "agent_question" TO public USING (EXISTS (SELECT 1 FROM "service_profile" p WHERE p."principal_id" = "agent_question"."reported_by" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid) AND ("agent_question"."needs_you_item_id" IS NULL OR EXISTS (SELECT 1 FROM "needs_you_item" p WHERE p."id" = "agent_question"."needs_you_item_id" AND p.workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid)));