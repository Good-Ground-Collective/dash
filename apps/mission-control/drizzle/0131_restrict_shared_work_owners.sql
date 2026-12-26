ALTER TABLE "agent_profile" DROP CONSTRAINT "agent_profile_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "artifact_comment" DROP CONSTRAINT "artifact_comment_author_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "bench_command" DROP CONSTRAINT "bench_command_requested_by_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" DROP CONSTRAINT "connection_github_guest_credential_connected_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "connection_jira_credential" DROP CONSTRAINT "connection_jira_credential_connected_by_user_id_fk";
--> statement-breakpoint
ALTER TABLE "mission_stop" DROP CONSTRAINT "mission_stop_requested_by_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "research_thread" DROP CONSTRAINT "research_thread_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "task_image" DROP CONSTRAINT "task_image_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "task" DROP CONSTRAINT "task_owner_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "agent_profile" ADD CONSTRAINT "agent_profile_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact_comment" ADD CONSTRAINT "artifact_comment_author_user_id_user_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bench_command" ADD CONSTRAINT "bench_command_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_github_guest_credential" ADD CONSTRAINT "connection_github_guest_credential_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connection_jira_credential" ADD CONSTRAINT "connection_jira_credential_connected_by_user_id_fk" FOREIGN KEY ("connected_by") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mission_stop" ADD CONSTRAINT "mission_stop_requested_by_user_id_user_id_fk" FOREIGN KEY ("requested_by_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_thread" ADD CONSTRAINT "research_thread_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task_image" ADD CONSTRAINT "task_image_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;