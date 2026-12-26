ALTER TABLE "objective_overlay" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
WITH "founded" AS (
	INSERT INTO "workspace" ("id", "name")
	SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
	WHERE (EXISTS (SELECT 1 FROM "objective_overlay") OR EXISTS (SELECT 1 FROM "objective_overlay_orphan")) AND NOT EXISTS (SELECT 1 FROM "workspace")
	RETURNING "id"
)
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT "founded"."id", "user"."id", CASE WHEN row_number() OVER (ORDER BY "user"."created_at", "user"."id") = 1 THEN 'owner' ELSE 'member' END
FROM "founded", "user"
WHERE "user"."kind" = 'user';--> statement-breakpoint
UPDATE "objective_overlay" SET "workspace_id" = COALESCE(
	(
		SELECT "workspace"."id" FROM "workspace_member"
		INNER JOIN "workspace" ON "workspace"."id" = "workspace_member"."workspace_id"
		WHERE "workspace_member"."user_id" = "objective_overlay"."user_id" AND EXISTS (
			SELECT 1 FROM "connection"
			WHERE "connection"."workspace_id" = "workspace"."id" AND (
				EXISTS (SELECT 1 FROM "objective_initiative" WHERE "connection_id" = "connection"."id" AND "node_id" = "objective_overlay"."node_id")
				OR EXISTS (SELECT 1 FROM "objective_epic" WHERE "connection_id" = "connection"."id" AND "node_id" = "objective_overlay"."node_id")
				OR EXISTS (SELECT 1 FROM "objective_ticket" WHERE "connection_id" = "connection"."id" AND "node_id" = "objective_overlay"."node_id")
			)
		)
		ORDER BY "workspace"."id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "workspace"."created_at", "workspace"."id"
		LIMIT 1
	),
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."user_id" = "objective_overlay"."user_id"
		ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
		LIMIT 1
	),
	(
		SELECT "id" FROM "workspace"
		ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
		LIMIT 1
	)
);--> statement-breakpoint
UPDATE "objective_overlay_orphan" SET "workspace_id" = COALESCE(
	(
		SELECT "workspace"."id" FROM "workspace_member"
		INNER JOIN "workspace" ON "workspace"."id" = "workspace_member"."workspace_id"
		WHERE "workspace_member"."user_id" = "objective_overlay_orphan"."user_id" AND EXISTS (
			SELECT 1 FROM "connection"
			WHERE "connection"."workspace_id" = "workspace"."id" AND (
				EXISTS (SELECT 1 FROM "objective_initiative" WHERE "connection_id" = "connection"."id" AND "node_id" = "objective_overlay_orphan"."node_id")
				OR EXISTS (SELECT 1 FROM "objective_epic" WHERE "connection_id" = "connection"."id" AND "node_id" = "objective_overlay_orphan"."node_id")
				OR EXISTS (SELECT 1 FROM "objective_ticket" WHERE "connection_id" = "connection"."id" AND "node_id" = "objective_overlay_orphan"."node_id")
			)
		)
		ORDER BY "workspace"."id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "workspace"."created_at", "workspace"."id"
		LIMIT 1
	),
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."user_id" = "objective_overlay_orphan"."user_id"
		ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
		LIMIT 1
	),
	(
		SELECT "id" FROM "workspace"
		ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
		LIMIT 1
	)
);--> statement-breakpoint
DELETE FROM "objective_overlay" USING (
	SELECT "user_id", "node_id", row_number() OVER (
		PARTITION BY "workspace_id", "node_id"
		ORDER BY "updated_at" DESC, "user_id"
	) AS "place"
	FROM "objective_overlay"
) AS "ranked"
WHERE "ranked"."place" > 1 AND "objective_overlay"."user_id" = "ranked"."user_id" AND "objective_overlay"."node_id" = "ranked"."node_id";--> statement-breakpoint
DELETE FROM "objective_overlay_orphan" USING (
	SELECT "user_id", "node_id", row_number() OVER (
		PARTITION BY "workspace_id", "node_id"
		ORDER BY greatest("orphaned_at", "kept_at") DESC, "kept_at" IS NULL, "user_id"
	) AS "place"
	FROM "objective_overlay_orphan"
) AS "ranked"
WHERE "ranked"."place" > 1 AND "objective_overlay_orphan"."user_id" = "ranked"."user_id" AND "objective_overlay_orphan"."node_id" = "ranked"."node_id";--> statement-breakpoint
ALTER TABLE "objective_overlay" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_overlay" DROP CONSTRAINT "objective_overlay_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "objective_overlay" DROP CONSTRAINT "objective_overlay_user_id_node_id_pk";--> statement-breakpoint
ALTER TABLE "objective_overlay" RENAME COLUMN "user_id" TO "updated_by";--> statement-breakpoint
ALTER TABLE "objective_overlay" ALTER COLUMN "updated_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_overlay" ADD CONSTRAINT "objective_overlay_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_overlay" ADD CONSTRAINT "objective_overlay_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_overlay" ADD CONSTRAINT "objective_overlay_workspace_id_node_id_pk" PRIMARY KEY("workspace_id","node_id");--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" DROP CONSTRAINT "objective_overlay_orphan_user_id_user_id_fk";--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" DROP CONSTRAINT "objective_overlay_orphan_user_id_node_id_pk";--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" RENAME COLUMN "user_id" TO "updated_by";--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ALTER COLUMN "updated_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ADD CONSTRAINT "objective_overlay_orphan_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ADD CONSTRAINT "objective_overlay_orphan_updated_by_user_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "objective_overlay_orphan" ADD CONSTRAINT "objective_overlay_orphan_workspace_id_node_id_pk" PRIMARY KEY("workspace_id","node_id");