ALTER TABLE "device_code" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "session" ADD COLUMN "active_workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "device_token" ADD COLUMN "active_workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "service_profile" ADD COLUMN "workspace_id" uuid;--> statement-breakpoint
ALTER TABLE "device_code" ADD CONSTRAINT "device_code_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "session" ADD CONSTRAINT "session_active_workspace_id_workspace_id_fk" FOREIGN KEY ("active_workspace_id") REFERENCES "public"."workspace"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "device_token" ADD CONSTRAINT "device_token_active_workspace_id_workspace_id_fk" FOREIGN KEY ("active_workspace_id") REFERENCES "public"."workspace"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_profile" ADD CONSTRAINT "service_profile_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
UPDATE "session" SET "active_workspace_id" = (
	SELECT "workspace_id" FROM "workspace_member"
	WHERE "workspace_member"."user_id" = "session"."user_id"
	ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
	LIMIT 1
);--> statement-breakpoint
UPDATE "device_token" SET "active_workspace_id" = (
	SELECT "workspace_id" FROM "workspace_member"
	WHERE "workspace_member"."user_id" = "device_token"."user_id"
	ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
	LIMIT 1
);--> statement-breakpoint
UPDATE "device_code" SET "workspace_id" = (
	SELECT "workspace_id" FROM "workspace_member"
	WHERE "workspace_member"."user_id" = "device_code"."user_id"
	ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
	LIMIT 1
)
WHERE "status" = 'approved';--> statement-breakpoint
UPDATE "service_profile" SET "workspace_id" = (
	SELECT "workspace_id" FROM "workspace_member"
	WHERE "workspace_member"."user_id" = "service_profile"."owner_user_id"
	ORDER BY "workspace_id" = 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000' DESC, "created_at", "workspace_id"
	LIMIT 1
);--> statement-breakpoint
ALTER TABLE "service_profile" ALTER COLUMN "workspace_id" SET NOT NULL;