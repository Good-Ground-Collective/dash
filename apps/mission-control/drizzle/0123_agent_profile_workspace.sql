ALTER TABLE "agent_profile" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
WITH "founded" AS (
	INSERT INTO "workspace" ("id", "name")
	SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
	WHERE EXISTS (SELECT 1 FROM "agent_profile") AND NOT EXISTS (SELECT 1 FROM "workspace")
	RETURNING "id"
)
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT "founded"."id", "user"."id", CASE WHEN row_number() OVER (ORDER BY "user"."created_at", "user"."id") = 1 THEN 'owner' ELSE 'member' END
FROM "founded", "user"
WHERE "user"."kind" = 'user';--> statement-breakpoint
UPDATE "agent_profile" SET "workspace_id" = COALESCE(
	(
		SELECT "service_profile"."workspace_id" FROM "agent_profile_bench"
		INNER JOIN "service_profile" ON "service_profile"."principal_id" = "agent_profile_bench"."bench_id"
		WHERE "agent_profile_bench"."agent_profile_id" = "agent_profile"."id"
		ORDER BY "service_profile"."workspace_id"
		LIMIT 1
	),
	(
		SELECT "workspace_id" FROM "workspace_member"
		WHERE "workspace_member"."user_id" = "agent_profile"."owner_user_id"
		ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
		LIMIT 1
	),
	(
		SELECT "id" FROM "workspace"
		ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
		LIMIT 1
	)
);--> statement-breakpoint
ALTER TABLE "agent_profile" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_profile" ADD CONSTRAINT "agent_profile_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DROP INDEX "agent_profile_owner_name_unique";--> statement-breakpoint
DO $$
DECLARE
	"clash" record;
	"copy" integer;
	"suffix" text;
	"base" text;
BEGIN
	FOR "clash" IN
		SELECT "id", "workspace_id", "name" FROM (
			SELECT "id", "workspace_id", "name", row_number() OVER (
				PARTITION BY "workspace_id", lower("name")
				ORDER BY "archived_at" IS NOT NULL, "created_at", "id"
			) AS "place"
			FROM "agent_profile"
		) AS "ranked"
		WHERE "place" > 1
		ORDER BY "workspace_id", lower("name"), "place"
	LOOP
		"copy" := 2;
		LOOP
			"suffix" := ' (' || "copy" || ')';
			"base" := left("clash"."name", 100 - length("suffix"));
			WHILE length("base" || "suffix") + length(regexp_replace("base", U&'[^\+010000-\+10FFFF]', '', 'g')) > 100 LOOP
				"base" := left("base", -1);
			END LOOP;
			EXIT WHEN NOT EXISTS (
				SELECT 1 FROM "agent_profile"
				WHERE "workspace_id" = "clash"."workspace_id" AND lower("name") = lower(rtrim("base") || "suffix")
			);
			"copy" := "copy" + 1;
		END LOOP;
		UPDATE "agent_profile" SET "name" = rtrim("base") || "suffix" WHERE "id" = "clash"."id";
	END LOOP;
END $$;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_profile_workspace_name_unique" ON "agent_profile" USING btree ("workspace_id",lower("name"));
