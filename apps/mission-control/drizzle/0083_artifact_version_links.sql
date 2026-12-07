ALTER TABLE "artifact_version" ADD COLUMN "links" jsonb;--> statement-breakpoint
UPDATE "artifact_version"
SET "links" = "artifact"."links"
FROM "artifact"
WHERE "artifact"."id" = "artifact_version"."artifact_id";
