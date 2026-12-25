DROP INDEX "connection_github_guest_credential_person_org_idx";--> statement-breakpoint
DROP INDEX "connection_jira_credential_person_site_email_idx";--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "connection_github_guest_credential" SET "workspace_id" = "connection"."workspace_id"
FROM "connection" WHERE "connection"."id" = "connection_github_guest_credential"."connection_id";--> statement-breakpoint
UPDATE "connection_jira_credential" SET "workspace_id" = "connection"."workspace_id"
FROM "connection" WHERE "connection"."id" = "connection_jira_credential"."connection_id";--> statement-breakpoint
DELETE FROM "connection" WHERE "id" IN (
	SELECT "connection_id" FROM (
		SELECT "connection_id", row_number() OVER (
			PARTITION BY "connection_github_guest_credential"."workspace_id", "organization"
			ORDER BY
				COALESCE("expires_at" > now(), true) DESC,
				"connection"."created_at",
				"connection_id"
		) AS "place"
		FROM "connection_github_guest_credential"
		JOIN "connection" ON "connection"."id" = "connection_id"
	) AS "ranked"
	WHERE "place" > 1
);--> statement-breakpoint
DELETE FROM "connection" WHERE "id" IN (
	SELECT "connection_id" FROM (
		SELECT "connection_id", row_number() OVER (
			PARTITION BY "connection_jira_credential"."workspace_id", "site", "email"
			ORDER BY "connection"."created_at", "connection_id"
		) AS "place"
		FROM "connection_jira_credential"
		JOIN "connection" ON "connection"."id" = "connection_id"
	) AS "ranked"
	WHERE "place" > 1
);--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ADD CONSTRAINT "connection_github_guest_credential_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD CONSTRAINT "connection_jira_credential_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "connection_github_guest_credential_workspace_org_idx" ON "connection_github_guest_credential" USING btree ("workspace_id","organization");--> statement-breakpoint
CREATE UNIQUE INDEX "connection_jira_credential_workspace_site_email_idx" ON "connection_jira_credential" USING btree ("workspace_id","site","email");
