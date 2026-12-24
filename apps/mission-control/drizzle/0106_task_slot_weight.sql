ALTER TABLE "task_bench_settings" ADD COLUMN "max_slots" integer;--> statement-breakpoint
ALTER TABLE "task" ADD COLUMN "slot_weight" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "task_bench_settings" ADD CONSTRAINT "task_bench_settings_max_slots_check" CHECK ("task_bench_settings"."max_slots" between 1 and 32);--> statement-breakpoint
ALTER TABLE "task" ADD CONSTRAINT "task_slot_weight_check" CHECK ("task"."slot_weight" between 1 and 21);