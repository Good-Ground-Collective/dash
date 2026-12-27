ALTER TABLE "objective_epic" ADD COLUMN "scope_key" text;--> statement-breakpoint
ALTER TABLE "objective_epic" ADD COLUMN "status_labels" text[];--> statement-breakpoint
ALTER TABLE "objective_epic" ADD COLUMN "project_status" text;--> statement-breakpoint
ALTER TABLE "objective_initiative" ADD COLUMN "scope_key" text;--> statement-breakpoint
ALTER TABLE "objective_initiative" ADD COLUMN "status_labels" text[];--> statement-breakpoint
ALTER TABLE "objective_initiative" ADD COLUMN "project_status" text;--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD COLUMN "scope_key" text;--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD COLUMN "status_labels" text[];--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD COLUMN "project_status" text;