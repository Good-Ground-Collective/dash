ALTER TABLE "objective_epic" ADD COLUMN "status_name" text DEFAULT 'To do' NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_epic" ADD COLUMN "stage" text DEFAULT 'todo' NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_initiative" ADD COLUMN "status_name" text DEFAULT 'To do' NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_initiative" ADD COLUMN "stage" text DEFAULT 'todo' NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD COLUMN "status_name" text DEFAULT 'To do' NOT NULL;--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD COLUMN "stage" text DEFAULT 'todo' NOT NULL;--> statement-breakpoint
UPDATE "objective_epic" SET "status_name" = 'Done', "stage" = 'done' WHERE "state" = 'closed';--> statement-breakpoint
UPDATE "objective_initiative" SET "status_name" = 'Done', "stage" = 'done' WHERE "state" = 'closed';--> statement-breakpoint
UPDATE "objective_ticket" SET "status_name" = 'Done', "stage" = 'done' WHERE "state" = 'closed';--> statement-breakpoint
ALTER TABLE "objective_epic" ALTER COLUMN "status_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "objective_epic" ALTER COLUMN "stage" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "objective_initiative" ALTER COLUMN "status_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "objective_initiative" ALTER COLUMN "stage" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "objective_ticket" ALTER COLUMN "status_name" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "objective_ticket" ALTER COLUMN "stage" DROP DEFAULT;
