INSERT INTO "connection_github_project_follow" ("connection_id", "project_id", "number", "title", "owner")
SELECT "initiative"."connection_id", "initiative"."node_id", (substring("initiative"."url" from '/projects/([0-9]+)'))::integer, "initiative"."title", "connection"."account_login"
FROM "objective_initiative" AS "initiative"
INNER JOIN "connection" ON "connection"."id" = "initiative"."connection_id"
WHERE "connection"."provider" = 'github'
	AND "initiative"."url" ~ '/projects/[0-9]+'
	AND NOT EXISTS (SELECT 1 FROM "connection_github_project_follow" AS "follow" WHERE "follow"."connection_id" = "initiative"."connection_id")
ON CONFLICT DO NOTHING;
