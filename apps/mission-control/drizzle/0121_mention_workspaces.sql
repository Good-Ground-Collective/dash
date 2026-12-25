ALTER TABLE "mention" DROP CONSTRAINT "mention_connection_id_connection_id_fk";
--> statement-breakpoint
DROP INDEX "mention_user_provider_external_id_idx";--> statement-breakpoint
ALTER TABLE "mention" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "mention" SET "workspace_id" = COALESCE(
	(SELECT "workspace_id" FROM "connection" WHERE "connection"."id" = "mention"."connection_id"),
	(
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
)
);--> statement-breakpoint
ALTER TABLE "mention" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mention" ADD CONSTRAINT "mention_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mention" ADD CONSTRAINT "mention_connection_workspace_fk" FOREIGN KEY ("connection_id","workspace_id") REFERENCES "public"."connection"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mention_workspace_user_provider_external_id_idx" ON "mention" USING btree ("workspace_id","user_id","provider","external_id");