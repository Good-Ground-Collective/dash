DROP INDEX "needs_you_item_open_idx";--> statement-breakpoint
ALTER TABLE "needs_you_item" ALTER COLUMN "reported_by" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "needs_you_item" ALTER COLUMN "session_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "owner_user_id" uuid;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "node_id" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "objective_title" text;--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_owner_user_id_user_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "needs_you_item_open_objective_idx" ON "needs_you_item" USING btree ("owner_user_id","node_id") WHERE "needs_you_item"."resolved_at" is null and "needs_you_item"."kind" = 'orphaned_objective';--> statement-breakpoint
CREATE UNIQUE INDEX "needs_you_item_open_idx" ON "needs_you_item" USING btree ("reported_by","session_id","agent_id") WHERE "needs_you_item"."resolved_at" is null and "needs_you_item"."kind" <> 'orphaned_objective';--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD CONSTRAINT "needs_you_item_subject_check" CHECK (("needs_you_item"."kind" = 'orphaned_objective' and "needs_you_item"."owner_user_id" is not null and "needs_you_item"."node_id" is not null and "needs_you_item"."reported_by" is null and "needs_you_item"."session_id" is null) or ("needs_you_item"."kind" <> 'orphaned_objective' and "needs_you_item"."reported_by" is not null and "needs_you_item"."session_id" is not null and "needs_you_item"."owner_user_id" is null and "needs_you_item"."node_id" is null and "needs_you_item"."objective_title" is null));