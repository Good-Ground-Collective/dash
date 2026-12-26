ALTER TABLE "review_pick_set" DROP CONSTRAINT "review_pick_set_pkey";--> statement-breakpoint
ALTER TABLE "review_pick_trigger" DROP CONSTRAINT "review_pick_trigger_user_id_pull_request_node_id_pk";--> statement-breakpoint
ALTER TABLE "review_pick_set" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "review_pick_trigger" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "review_pick_set" SET "workspace_id" = "only_holder"."workspace_id"
FROM (
	SELECT "github_pull_request"."node_id", min("connection"."workspace_id"::text)::uuid AS "workspace_id"
	FROM "github_pull_request"
	INNER JOIN "connection" ON "connection"."id" = "github_pull_request"."connection_id"
	GROUP BY "github_pull_request"."node_id"
	HAVING count(DISTINCT "connection"."workspace_id") = 1
) AS "only_holder"
WHERE "only_holder"."node_id" = "review_pick_set"."pull_request_node_id";--> statement-breakpoint
DELETE FROM "review_pick_set" WHERE "workspace_id" IS NULL;--> statement-breakpoint
WITH "holder" AS (
	SELECT DISTINCT "github_pull_request"."node_id", "connection"."workspace_id"
	FROM "github_pull_request"
	INNER JOIN "connection" ON "connection"."id" = "github_pull_request"."connection_id"
)
INSERT INTO "review_pick_trigger" ("user_id", "workspace_id", "pull_request_node_id", "first_requested_at")
SELECT "review_pick_trigger"."user_id", "holder"."workspace_id", "review_pick_trigger"."pull_request_node_id", "review_pick_trigger"."first_requested_at"
FROM "review_pick_trigger"
INNER JOIN "holder" ON "holder"."node_id" = "review_pick_trigger"."pull_request_node_id"
WHERE (SELECT count(*) FROM "holder" AS "other" WHERE "other"."node_id" = "review_pick_trigger"."pull_request_node_id") = 1
	OR EXISTS (
		SELECT 1 FROM "workspace_member"
		WHERE "workspace_member"."workspace_id" = "holder"."workspace_id" AND "workspace_member"."user_id" = "review_pick_trigger"."user_id"
	);--> statement-breakpoint
DELETE FROM "review_pick_trigger" WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "review_pick_set" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review_pick_trigger" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review_pick_set" ADD CONSTRAINT "review_pick_set_pk" PRIMARY KEY("workspace_id","pull_request_node_id");--> statement-breakpoint
ALTER TABLE "review_pick_trigger" ADD CONSTRAINT "review_pick_trigger_pk" PRIMARY KEY("user_id","workspace_id","pull_request_node_id");--> statement-breakpoint
ALTER TABLE "review_pick_set" ADD CONSTRAINT "review_pick_set_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_pick_trigger" ADD CONSTRAINT "review_pick_trigger_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;
