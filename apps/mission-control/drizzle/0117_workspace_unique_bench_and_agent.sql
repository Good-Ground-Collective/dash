DROP INDEX "service_profile_bench_id_idx";--> statement-breakpoint
DROP INDEX "service_profile_agent_name_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "service_profile_workspace_bench_id_idx" ON "service_profile" USING btree ("workspace_id","bench_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_profile_workspace_agent_name_idx" ON "service_profile" USING btree ("workspace_id","agent_name");