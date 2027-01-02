CREATE TABLE "task_session_options" (
	"task_id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"models" jsonb NOT NULL,
	"commands" jsonb NOT NULL,
	"current_model" text,
	"reported_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "task_session_options" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "task_session_options" ADD CONSTRAINT "task_session_options_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_session_options" ADD CONSTRAINT "task_session_options_task_workspace_fk" FOREIGN KEY ("task_id","workspace_id") REFERENCES "public"."task"("id","workspace_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "task_session_options_workspace_task_idx" ON "task_session_options" USING btree ("workspace_id","task_id");--> statement-breakpoint
CREATE POLICY "task_session_options_workspace" ON "task_session_options" AS PERMISSIVE FOR ALL TO public USING (workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid);