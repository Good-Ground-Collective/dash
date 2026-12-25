ALTER TABLE "connection" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "install_request" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "connection" SET "workspace_id" = (
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
);--> statement-breakpoint
UPDATE "install_request" SET "workspace_id" = (
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
);--> statement-breakpoint
UPDATE "github_pull_review_submission" SET "workspace_id" = COALESCE(
	(SELECT "workspace_id" FROM "connection" WHERE "connection"."id" = "github_pull_review_submission"."connection_id"),
	(
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
)
);--> statement-breakpoint
DELETE FROM "github_pull_review_submission" WHERE "workspace_id" IS NULL;--> statement-breakpoint
DELETE FROM "install_request" WHERE "workspace_id" IS NULL;--> statement-breakpoint
DELETE FROM "connection" WHERE "workspace_id" IS NULL;--> statement-breakpoint
ALTER TABLE "connection" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "install_request" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "install_request" DROP CONSTRAINT "install_request_user_id_provider_account_external_id_pk";--> statement-breakpoint
ALTER TABLE "install_request" ADD CONSTRAINT "install_request_pk" PRIMARY KEY("workspace_id","user_id","provider","account_external_id");--> statement-breakpoint
ALTER TABLE "connection" ADD CONSTRAINT "connection_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "install_request" ADD CONSTRAINT "install_request_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "github_pull_review_submission" ADD CONSTRAINT "github_pull_review_submission_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "connection_workspace_id_idx" ON "connection" USING btree ("workspace_id");--> statement-breakpoint
CREATE INDEX "github_pull_review_submission_workspace_id_idx" ON "github_pull_review_submission" USING btree ("workspace_id");