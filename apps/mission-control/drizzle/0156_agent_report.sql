CREATE TABLE "agent_report" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"reported_by" uuid,
	"task_id" uuid,
	"reporter_name" text NOT NULL,
	"harness" text NOT NULL,
	"session_id" text NOT NULL,
	"agent_id" text,
	"agent_type" text,
	"repository" text,
	"kind" text NOT NULL,
	"area" text NOT NULL,
	"component" text,
	"summary" text NOT NULL,
	"details" text NOT NULL,
	"workaround" text,
	"suggestion" text,
	"dash_hooks_version" text,
	"bench_name" text,
	"daemon_version" text,
	"sandbox" text,
	"written_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agent_report_kind_check" CHECK ("agent_report"."kind" in ('problem', 'improvement'))
);
--> statement-breakpoint
ALTER TABLE "agent_report" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "agent_report" ADD CONSTRAINT "agent_report_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_report" ADD CONSTRAINT "agent_report_reported_by_workspace_fk" FOREIGN KEY ("reported_by","workspace_id") REFERENCES "public"."service_profile"("principal_id","workspace_id") ON DELETE set null ("reported_by") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_report" ADD CONSTRAINT "agent_report_task_id_workspace_fk" FOREIGN KEY ("task_id","workspace_id") REFERENCES "public"."task"("id","workspace_id") ON DELETE set null ("task_id") ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agent_report_session_idx" ON "agent_report" USING btree ("workspace_id","reported_by","session_id");--> statement-breakpoint
CREATE INDEX "agent_report_received_idx" ON "agent_report" USING btree ("workspace_id","received_at");--> statement-breakpoint
CREATE INDEX "agent_report_reported_by_idx" ON "agent_report" USING btree ("reported_by");--> statement-breakpoint
CREATE INDEX "agent_report_task_id_idx" ON "agent_report" USING btree ("task_id");--> statement-breakpoint
CREATE POLICY "agent_report_workspace" ON "agent_report" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);