CREATE TABLE "mission_note_resume" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workspace_id" uuid NOT NULL,
	"repository" text DEFAULT '' NOT NULL,
	"scope_kind" text NOT NULL,
	"scope_id" text NOT NULL,
	"resumed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "mission_note_resume_scope_kind_check" CHECK ("mission_note_resume"."scope_kind" in ('epic', 'initiative'))
);--> statement-breakpoint
ALTER TABLE "mission_note_resume" ADD CONSTRAINT "mission_note_resume_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_note_resume_scope_idx" ON "mission_note_resume" USING btree ("workspace_id","repository","scope_kind","scope_id");--> statement-breakpoint
ALTER TABLE "mission_note" DROP CONSTRAINT "mission_note_owner_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "mission_status" DROP CONSTRAINT "mission_status_owner_user_id_user_id_fk";--> statement-breakpoint
DROP INDEX "mission_note_mark_scope_idx";--> statement-breakpoint
DROP INDEX "mission_note_scope_idx";--> statement-breakpoint
DROP INDEX "mission_note_current_handoff_idx";--> statement-breakpoint
DROP INDEX "mission_status_scope_idx";--> statement-breakpoint
DROP INDEX "task_open_mission_idx";--> statement-breakpoint
ALTER TABLE "mission_note" ALTER COLUMN "owner_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "mission_note_mark" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "mission_note" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "mission_status" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
WITH "founded" AS (
	INSERT INTO "workspace" ("id", "name")
	SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
	WHERE (EXISTS (SELECT 1 FROM "mission_note") OR EXISTS (SELECT 1 FROM "mission_note_mark")) AND NOT EXISTS (SELECT 1 FROM "workspace")
	RETURNING "id"
)
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT "founded"."id", "user"."id", CASE WHEN row_number() OVER (ORDER BY "user"."created_at", "user"."id") = 1 THEN 'owner' ELSE 'member' END
FROM "founded", "user"
WHERE "user"."kind" = 'user';--> statement-breakpoint
UPDATE "task" SET "state" = 'cancelled', "ended_at" = now(), "claim_id" = NULL, "lease_expires_at" = NULL, "question_id" = NULL
FROM (
	SELECT "id", row_number() OVER (
		PARTITION BY "workspace_id", "mission_objective_id"
		ORDER BY
			"stop_requested_at" IS NULL AND "cancel_requested_at" IS NULL DESC,
			"state" IN ('running', 'waiting_on_you') DESC,
			"queued_at" DESC,
			"id"
	) AS "place"
	FROM "task"
	WHERE "mission_objective_id" IS NOT NULL AND "state" IN ('queued', 'running', 'waiting_on_you', 'resumable')
) AS "ranked"
WHERE "ranked"."place" > 1 AND "task"."id" = "ranked"."id";--> statement-breakpoint
UPDATE "mission_status" SET "workspace_id" = "service_profile"."workspace_id" FROM "service_profile" WHERE "service_profile"."principal_id" = "mission_status"."reported_by";--> statement-breakpoint
DELETE FROM "mission_status" USING (
	SELECT "id", row_number() OVER (
		PARTITION BY "workspace_id", "repository", "scope_kind", "scope_id"
		ORDER BY
			("message" -> 'payload' -> 'status' ->> 'complete') IS NOT DISTINCT FROM 'true',
			"emitted_at" DESC,
			"received_at" DESC,
			"id"
	) AS "place"
	FROM "mission_status"
) AS "ranked"
WHERE "ranked"."place" > 1 AND "mission_status"."id" = "ranked"."id";--> statement-breakpoint
UPDATE "mission_note" SET "workspace_id" = COALESCE(
	(
		SELECT "workspace_id" FROM "service_profile"
		WHERE "service_profile"."principal_id" = "mission_note"."reported_by"
	),
	(
		SELECT "service_profile"."workspace_id" FROM "agent_question"
		INNER JOIN "service_profile" ON "service_profile"."principal_id" = "agent_question"."reported_by"
		WHERE "agent_question"."id" = "mission_note"."question_id"
	),
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."user_id" = "mission_note"."owner_user_id"
		ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
		LIMIT 1
	)
);--> statement-breakpoint
DO $$
DECLARE
	"unplaced" integer;
BEGIN
	SELECT count(*) INTO "unplaced" FROM "mission_note" WHERE "workspace_id" IS NULL;
	IF "unplaced" > 0 THEN
		RAISE EXCEPTION 'Mission notes with no workspace to go to: %. Make each note''s owner a member of a workspace, then run the upgrade again.', "unplaced";
	END IF;
END $$;--> statement-breakpoint
UPDATE "mission_note" SET "replaced_by" = NULL
FROM "mission_note" AS "replacing"
WHERE "replacing"."id" = "mission_note"."replaced_by" AND "replacing"."workspace_id" <> "mission_note"."workspace_id";--> statement-breakpoint
WITH "crowded" AS (
	SELECT "workspace_id", "repository", "scope_kind", "scope_id"
	FROM "mission_note"
	WHERE "kind" = 'handoff' AND "replaced_by" IS NULL
	GROUP BY "workspace_id", "repository", "scope_kind", "scope_id"
	HAVING count(*) > 1
), "chain" AS (
	SELECT "id", lead("id") OVER (
		PARTITION BY "workspace_id", "repository", "scope_kind", "scope_id"
		ORDER BY "received_at", "written_at", "id"
	) AS "next_id"
	FROM "mission_note"
	INNER JOIN "crowded" USING ("workspace_id", "repository", "scope_kind", "scope_id")
	WHERE "kind" = 'handoff'
)
UPDATE "mission_note" SET "replaced_by" = "chain"."next_id" FROM "chain" WHERE "chain"."id" = "mission_note"."id";--> statement-breakpoint
UPDATE "mission_note_mark" SET "workspace_id" = COALESCE(
	(
		SELECT "workspace_id" FROM "mission_note"
		WHERE "mission_note"."owner_user_id" = "mission_note_mark"."owner_user_id"
			AND "mission_note"."repository" = "mission_note_mark"."repository"
			AND "mission_note"."scope_kind" = "mission_note_mark"."scope_kind"
			AND "mission_note"."scope_id" = "mission_note_mark"."scope_id"
		ORDER BY "received_at" DESC, "written_at" DESC, "id"
		LIMIT 1
	),
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."user_id" = "mission_note_mark"."owner_user_id"
		ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
		LIMIT 1
	)
);--> statement-breakpoint
DELETE FROM "mission_note_mark" WHERE "workspace_id" IS NULL;--> statement-breakpoint
INSERT INTO "mission_note_resume" ("workspace_id", "repository", "scope_kind", "scope_id", "resumed_at")
SELECT "workspace_id", "repository", "scope_kind", "scope_id", max("resumed_at")
FROM "mission_note_mark"
WHERE "resumed_at" IS NOT NULL
GROUP BY "workspace_id", "repository", "scope_kind", "scope_id";--> statement-breakpoint
DELETE FROM "mission_note_mark" WHERE "seen_at" IS NULL;--> statement-breakpoint
ALTER TABLE "mission_note_mark" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mission_note" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mission_status" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mission_note_mark" ALTER COLUMN "seen_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mission_note_mark" DROP COLUMN "resumed_at";--> statement-breakpoint
ALTER TABLE "mission_status" DROP COLUMN "owner_user_id";--> statement-breakpoint
ALTER TABLE "mission_note_mark" ADD CONSTRAINT "mission_note_mark_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_note" ADD CONSTRAINT "mission_note_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_status" ADD CONSTRAINT "mission_status_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_note_mark_scope_idx" ON "mission_note_mark" USING btree ("workspace_id","owner_user_id","repository","scope_kind","scope_id");--> statement-breakpoint
CREATE INDEX "mission_note_scope_idx" ON "mission_note" USING btree ("workspace_id","repository","scope_kind","scope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "mission_note_current_handoff_idx" ON "mission_note" USING btree ("workspace_id","repository","scope_kind","scope_id") WHERE "mission_note"."kind" = 'handoff' and "mission_note"."replaced_by" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "mission_status_scope_idx" ON "mission_status" USING btree ("workspace_id","repository","scope_kind","scope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "task_open_mission_idx" ON "task" USING btree ("workspace_id","mission_objective_id") WHERE "task"."mission_objective_id" is not null and "task"."state" in ('queued', 'running', 'waiting_on_you', 'resumable');