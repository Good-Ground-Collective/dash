ALTER TABLE "artifact_version" DROP CONSTRAINT "artifact_version_kind_check";--> statement-breakpoint
ALTER TABLE "artifact" DROP CONSTRAINT "artifact_kind_check";--> statement-breakpoint
ALTER TABLE "artifact_comment" ADD COLUMN "text_anchor" jsonb;--> statement-breakpoint
ALTER TABLE "artifact_comment" ADD CONSTRAINT "artifact_comment_one_anchor_check" CHECK ("artifact_comment"."anchor" is null or "artifact_comment"."text_anchor" is null);--> statement-breakpoint
ALTER TABLE "artifact_version" ADD CONSTRAINT "artifact_version_kind_check" CHECK ("artifact_version"."kind" in ('html', 'image', 'markdown', 'document', 'mermaid'));--> statement-breakpoint
ALTER TABLE "artifact" ADD CONSTRAINT "artifact_kind_check" CHECK ("artifact"."kind" in ('html', 'image', 'markdown', 'document', 'mermaid'));