DROP INDEX "briefing_user_id_started_at_idx";--> statement-breakpoint
ALTER TABLE "briefing" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
WITH "founded" AS (
	INSERT INTO "workspace" ("id", "name")
	SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
	WHERE EXISTS (SELECT 1 FROM "briefing") AND NOT EXISTS (SELECT 1 FROM "workspace")
	RETURNING "id"
)
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT "founded"."id", "user"."id", CASE WHEN row_number() OVER (ORDER BY "user"."created_at", "user"."id") = 1 THEN 'owner' ELSE 'member' END
FROM "founded", "user"
WHERE "user"."kind" = 'user';--> statement-breakpoint
UPDATE "briefing" SET "workspace_id" = COALESCE(
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' AND "workspace_member"."user_id" = "briefing"."user_id"
	),
	(
		SELECT "workspace"."id" FROM "workspace_member"
		INNER JOIN "workspace" ON "workspace"."id" = "workspace_member"."workspace_id"
		WHERE "workspace_member"."user_id" = "briefing"."user_id" AND "workspace_member"."created_at" <= "briefing"."started_at"
		ORDER BY "workspace"."created_at", "workspace"."id"
		LIMIT 1
	)
);--> statement-breakpoint
UPDATE "briefing" SET
	"user_id" = NULL,
	"sections" = NULL,
	"paragraphs" = NULL,
	"workspace_id" = (
		SELECT "id" FROM "workspace"
		ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
		LIMIT 1
	)
WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "briefing" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "briefing" ADD CONSTRAINT "briefing_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "briefing_user_id_workspace_id_started_at_idx" ON "briefing" USING btree ("user_id","workspace_id","started_at");
