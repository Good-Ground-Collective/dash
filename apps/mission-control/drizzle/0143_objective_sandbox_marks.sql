ALTER TABLE "objective_detail" ADD COLUMN "sandbox" text;--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD COLUMN "sandbox" text;--> statement-breakpoint
ALTER TABLE "objective_detail" ADD CONSTRAINT "objective_detail_sandbox_check" CHECK ("objective_detail"."sandbox" in ('host', 'container'));--> statement-breakpoint
ALTER TABLE "objective_ticket" ADD CONSTRAINT "objective_ticket_sandbox_check" CHECK ("objective_ticket"."sandbox" in ('host', 'container'));