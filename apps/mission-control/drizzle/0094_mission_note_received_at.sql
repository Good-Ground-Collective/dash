ALTER TABLE "mission_note" ADD COLUMN "received_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "mission_note" SET "received_at" = "written_at";
