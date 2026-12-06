ALTER TABLE "artifact_version" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "artifact_version" ADD COLUMN "kind" text;--> statement-breakpoint
UPDATE "artifact_version"
SET "title" = "artifact"."title", "kind" = "artifact"."kind"
FROM "artifact"
WHERE "artifact"."id" = "artifact_version"."artifact_id";--> statement-breakpoint
ALTER TABLE "artifact_version" ALTER COLUMN "title" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact_version" ALTER COLUMN "kind" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact_version" ADD CONSTRAINT "artifact_version_kind_check" CHECK ("artifact_version"."kind" in ('html', 'image', 'markdown', 'mermaid'));
