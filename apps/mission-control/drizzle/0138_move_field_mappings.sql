CREATE TABLE "tracker_mapping_priority_value" (
	"mapping_id" uuid NOT NULL,
	"priority" text NOT NULL,
	"value" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tracker_mapping" ADD COLUMN "priority_field_name" text;--> statement-breakpoint
ALTER TABLE "tracker_mapping" ADD COLUMN "due_date_field_name" text;--> statement-breakpoint
ALTER TABLE "tracker_mapping_priority_value" ADD CONSTRAINT "tracker_mapping_priority_value_mapping_id_tracker_mapping_id_fk" FOREIGN KEY ("mapping_id") REFERENCES "public"."tracker_mapping"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tracker_mapping_priority_value_idx" ON "tracker_mapping_priority_value" USING btree ("mapping_id","value");--> statement-breakpoint
CREATE TEMPORARY TABLE "moved_field_choice" AS
SELECT "connection"."workspace_id",
	"connection"."provider",
	CASE
		WHEN "connection"."provider" = 'jira' THEN 'jira:' || lower(coalesce("credential"."site", (
			SELECT substring("ticket"."url" from '^https://([^/]+)/browse/')
			FROM "objective_ticket" AS "ticket"
			WHERE "ticket"."connection_id" = "connection"."id"
				AND lower(substring("ticket"."url" from '/browse/([A-Za-z0-9_]+)-[0-9]+')) = lower("choice"."scope_node_id")
			LIMIT 1
		))) || '/' || upper("choice"."scope_node_id")
		ELSE 'github:' || lower("choice"."scope_node_id")
	END AS "scope_key",
	"choice"."connection_id",
	"choice"."scope_node_id",
	"choice"."kind",
	"choice"."field_id",
	"choice"."field_name",
	row_number() OVER (
		ORDER BY "sync"."connection_id" IS NULL OR "sync"."last_error" IS NOT NULL, "connection"."account_login", "connection"."created_at", "connection"."id"
	) AS "precedence"
FROM "tracker_field_choice" AS "choice"
INNER JOIN "connection" ON "connection"."id" = "choice"."connection_id"
LEFT JOIN "connection_jira_credential" AS "credential" ON "credential"."connection_id" = "connection"."id"
LEFT JOIN "objective_sync" AS "sync" ON "sync"."connection_id" = "connection"."id";--> statement-breakpoint
INSERT INTO "tracker_mapping" ("workspace_id", "provider", "scope_key")
SELECT DISTINCT "workspace_id", "provider", "scope_key"
FROM "moved_field_choice"
WHERE "scope_key" IS NOT NULL
ON CONFLICT ("workspace_id", "scope_key") DO NOTHING;--> statement-breakpoint
UPDATE "tracker_mapping" AS "mapping"
SET "priority_field" = "chosen"."field_id", "priority_field_name" = "chosen"."field_name"
FROM (
	SELECT DISTINCT ON ("workspace_id", "scope_key") *
	FROM "moved_field_choice"
	WHERE "kind" = 'priority'
	ORDER BY "workspace_id", "scope_key", "precedence"
) AS "chosen"
WHERE "mapping"."workspace_id" = "chosen"."workspace_id" AND "mapping"."scope_key" = "chosen"."scope_key";--> statement-breakpoint
UPDATE "tracker_mapping" AS "mapping"
SET "due_date_field" = "chosen"."field_id", "due_date_field_name" = "chosen"."field_name"
FROM (
	SELECT DISTINCT ON ("workspace_id", "scope_key") *
	FROM "moved_field_choice"
	WHERE "kind" = 'due_date'
	ORDER BY "workspace_id", "scope_key", "precedence"
) AS "chosen"
WHERE "mapping"."workspace_id" = "chosen"."workspace_id" AND "mapping"."scope_key" = "chosen"."scope_key";--> statement-breakpoint
CREATE TEMPORARY TABLE "moved_priority_value" AS
SELECT "mapping"."id" AS "mapping_id",
	"held"."connection_id",
	"held"."raw_value",
	"held"."default_priority",
	"held"."override_priority",
	"choice"."precedence",
	(
		SELECT count(*)
		FROM "objective_ticket" AS "ticket"
		WHERE "ticket"."connection_id" = "held"."connection_id"
			AND "ticket"."priority_field_id" = "held"."field_id"
			AND "ticket"."priority_raw" = "held"."raw_value"
			AND (
				"mapping"."provider" <> 'jira'
				OR lower(substring("ticket"."url" from '/browse/([A-Za-z0-9_]+)-[0-9]+')) = lower("choice"."scope_node_id")
			)
	) AS "ticket_count"
FROM "moved_field_choice" AS "choice"
INNER JOIN "tracker_mapping" AS "mapping"
	ON "mapping"."workspace_id" = "choice"."workspace_id"
	AND "mapping"."scope_key" = "choice"."scope_key"
	AND "mapping"."priority_field" = "choice"."field_id"
INNER JOIN "tracker_priority_value" AS "held"
	ON "held"."connection_id" = "choice"."connection_id"
	AND lower("held"."scope_node_id") = lower("choice"."scope_node_id")
	AND "held"."field_id" = "choice"."field_id"
WHERE "choice"."kind" = 'priority';--> statement-breakpoint
INSERT INTO "tracker_mapping_seen_value" ("mapping_id", "kind", "value", "ticket_count")
SELECT "mapping_id", 'priority', "raw_value", sum("ticket_count")::integer
FROM "moved_priority_value"
GROUP BY "mapping_id", "raw_value"
ON CONFLICT ("mapping_id", "kind", "value") DO NOTHING;--> statement-breakpoint
INSERT INTO "tracker_mapping_priority_value" ("mapping_id", "priority", "value")
SELECT "mapping_id", "priority", "raw_value"
FROM (
	SELECT DISTINCT ON ("mapping_id", "raw_value")
		"mapping_id", "raw_value", coalesce("override_priority", "default_priority") AS "priority"
	FROM "moved_priority_value"
	ORDER BY "mapping_id", "raw_value", "override_priority" IS NULL, "precedence"
) AS "effective"
WHERE "priority" IN ('P1', 'P2', 'P3')
ON CONFLICT ("mapping_id", "value") DO NOTHING;--> statement-breakpoint
DROP TABLE "moved_priority_value";--> statement-breakpoint
DROP TABLE "moved_field_choice";--> statement-breakpoint
DROP TABLE "tracker_field_choice" CASCADE;--> statement-breakpoint
DROP TABLE "tracker_priority_value" CASCADE;
