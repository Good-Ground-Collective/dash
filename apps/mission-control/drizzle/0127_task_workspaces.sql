ALTER TABLE "task" DROP CONSTRAINT "task_thread_id_research_thread_id_fk";--> statement-breakpoint
ALTER TABLE "research_thread" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
WITH "founded" AS (
	INSERT INTO "workspace" ("id", "name")
	SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
	WHERE EXISTS (SELECT 1 FROM "research_thread") AND NOT EXISTS (SELECT 1 FROM "workspace")
	RETURNING "id"
)
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT "founded"."id", "user"."id", CASE WHEN row_number() OVER (ORDER BY "user"."created_at", "user"."id") = 1 THEN 'owner' ELSE 'member' END
FROM "founded", "user"
WHERE "user"."kind" = 'user';--> statement-breakpoint
UPDATE "research_thread" SET "workspace_id" = COALESCE(
	(
		SELECT "service_profile"."workspace_id" FROM "task"
		INNER JOIN "service_profile" ON "service_profile"."principal_id" = "task"."service_profile_id"
		WHERE "task"."thread_id" = "research_thread"."id"
		ORDER BY "task"."state" IN ('queued', 'running', 'waiting_on_you', 'resumable') DESC, "task"."queued_at" DESC, "task"."id"
		LIMIT 1
	),
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."user_id" = "research_thread"."owner_user_id"
		ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
		LIMIT 1
	),
	(
		SELECT "id" FROM "workspace"
		ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
		LIMIT 1
	)
);--> statement-breakpoint
UPDATE "task" SET "workspace_id" = "research_thread"."workspace_id" FROM "research_thread" WHERE "research_thread"."id" = "task"."thread_id";--> statement-breakpoint
ALTER TABLE "research_thread" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "task" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "research_thread" ADD CONSTRAINT "research_thread_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_thread" ADD CONSTRAINT "research_thread_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_thread_workspace_fk" FOREIGN KEY ("thread_id","workspace_id") REFERENCES "public"."research_thread"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "research_thread_workspace_updated_idx" ON "research_thread" USING btree ("workspace_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "task_workspace_queued_idx" ON "task" USING btree ("workspace_id","queued_at");