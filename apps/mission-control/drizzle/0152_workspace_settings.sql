CREATE TABLE "workspace_setting" (
	"workspace_id" uuid PRIMARY KEY NOT NULL,
	"briefing_monthly_budget_micro_usd" bigint,
	"summary_monthly_budget_micro_usd" bigint,
	"mention_monthly_budget_micro_usd" bigint,
	"review_pick_monthly_budget_micro_usd" bigint,
	"briefing_hours" smallint[],
	"time_zone" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_setting_briefing_budget_check" CHECK ("workspace_setting"."briefing_monthly_budget_micro_usd" >= 0),
	CONSTRAINT "workspace_setting_summary_budget_check" CHECK ("workspace_setting"."summary_monthly_budget_micro_usd" >= 0),
	CONSTRAINT "workspace_setting_mention_budget_check" CHECK ("workspace_setting"."mention_monthly_budget_micro_usd" >= 0),
	CONSTRAINT "workspace_setting_review_pick_budget_check" CHECK ("workspace_setting"."review_pick_monthly_budget_micro_usd" >= 0),
	CONSTRAINT "workspace_setting_briefing_hours_check" CHECK (cardinality("workspace_setting"."briefing_hours") > 0 and array_position("workspace_setting"."briefing_hours", null) is null and 0 <= all("workspace_setting"."briefing_hours") and 23 >= all("workspace_setting"."briefing_hours"))
);
--> statement-breakpoint
ALTER TABLE "workspace_setting" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workspace_setting" ADD CONSTRAINT "workspace_setting_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "workspace_setting_workspace" ON "workspace_setting" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);