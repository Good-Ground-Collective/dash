ALTER TABLE "mention_spend" DROP CONSTRAINT "mention_spend_mention_id_mention_id_fk";
--> statement-breakpoint
DROP INDEX "review_pick_spend_pull_request_head_spent_at_idx";--> statement-breakpoint
ALTER TABLE "mention_spend" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "review_pick_spend" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "agent_summary_spend" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
UPDATE "mention_spend" SET "workspace_id" = COALESCE(
	(SELECT "workspace_id" FROM "mention" WHERE "mention"."id" = "mention_spend"."mention_id"),
	(
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
)
);--> statement-breakpoint
UPDATE "review_pick_spend" SET "workspace_id" = COALESCE(
	(
	SELECT "workspace_id" FROM "review_pick_set" AS s
	WHERE s."pull_request_node_id" = "review_pick_spend"."pull_request_node_id"
		AND s."head_sha" = "review_pick_spend"."head_sha"
	ORDER BY s."picked_at" = "review_pick_spend"."spent_at" DESC, s."workspace_id"
	LIMIT 1
),
	(
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
)
);--> statement-breakpoint
UPDATE "agent_summary_spend" SET "workspace_id" = COALESCE(
	(
	SELECT (array_agg("workspace_id"))[1] FROM "service_profile"
	WHERE "service_profile"."owner_user_id" = "agent_summary_spend"."user_id"
	HAVING count(DISTINCT "workspace_id") = 1
),
	(
	SELECT "id" FROM "workspace"
	ORDER BY "id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "id"
	LIMIT 1
)
);--> statement-breakpoint
ALTER TABLE "mention_spend" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "review_pick_spend" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_summary_spend" ALTER COLUMN "workspace_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "mention" ADD CONSTRAINT "mention_id_workspace_id_unique" UNIQUE("id","workspace_id");--> statement-breakpoint
ALTER TABLE "mention_spend" ADD CONSTRAINT "mention_spend_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mention_spend" ADD CONSTRAINT "mention_spend_mention_workspace_fk" FOREIGN KEY ("mention_id","workspace_id") REFERENCES "public"."mention"("id","workspace_id") ON DELETE set null ("mention_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_pick_spend" ADD CONSTRAINT "review_pick_spend_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_summary_spend" ADD CONSTRAINT "agent_summary_spend_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "mention_spend_workspace_id_spent_at_idx" ON "mention_spend" USING btree ("workspace_id","spent_at");--> statement-breakpoint
CREATE INDEX "review_pick_spend_workspace_id_spent_at_idx" ON "review_pick_spend" USING btree ("workspace_id","spent_at");--> statement-breakpoint
CREATE UNIQUE INDEX "review_pick_spend_workspace_pull_request_head_spent_at_idx" ON "review_pick_spend" USING btree ("workspace_id","pull_request_node_id","head_sha","spent_at");--> statement-breakpoint
CREATE INDEX "agent_summary_spend_workspace_id_spent_at_idx" ON "agent_summary_spend" USING btree ("workspace_id","spent_at");--> statement-breakpoint
ALTER TABLE "mention_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "review_pick_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_summary_spend" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "mention_spend_workspace" ON "mention_spend" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "review_pick_spend_workspace" ON "review_pick_spend" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "agent_summary_spend_workspace" ON "agent_summary_spend" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);