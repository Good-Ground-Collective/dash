CREATE TABLE "workspace_member" (
	"workspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspace_member_workspace_id_user_id_pk" PRIMARY KEY("workspace_id","user_id"),
	CONSTRAINT "workspace_member_role_check" CHECK ("workspace_member"."role" in ('owner', 'member'))
);
--> statement-breakpoint
CREATE TABLE "workspace" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workspace_member" ADD CONSTRAINT "workspace_member_workspace_id_workspace_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspace"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_member" ADD CONSTRAINT "workspace_member_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workspace_member_user_id_idx" ON "workspace_member" USING btree ("user_id");--> statement-breakpoint
INSERT INTO "workspace" ("id", "name")
SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', 'Good Ground Collective'
WHERE EXISTS (SELECT 1 FROM "user" WHERE "kind" = 'user')
ON CONFLICT DO NOTHING;--> statement-breakpoint
INSERT INTO "workspace_member" ("workspace_id", "user_id", "role")
SELECT 'd5d2a959-7b8d-51b2-bbb7-30fe41aca000', "id", CASE WHEN row_number() OVER (ORDER BY "created_at", "id") = 1 THEN 'owner' ELSE 'member' END
FROM "user"
WHERE "kind" = 'user'
ON CONFLICT DO NOTHING;
