CREATE TABLE "artifact_question" (
	"artifact_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_question_artifact_id_question_id_pk" PRIMARY KEY("artifact_id","question_id")
);
--> statement-breakpoint
ALTER TABLE "artifact" DROP CONSTRAINT "artifact_question_id_agent_question_id_fk";
--> statement-breakpoint
DROP INDEX "artifact_question_idx";--> statement-breakpoint
ALTER TABLE "artifact_question" ADD CONSTRAINT "artifact_question_artifact_id_artifact_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact_question" ADD CONSTRAINT "artifact_question_question_id_agent_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."agent_question"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artifact_question_question_idx" ON "artifact_question" USING btree ("question_id");--> statement-breakpoint
INSERT INTO "artifact_question" ("artifact_id", "question_id", "created_at") SELECT "id", "question_id", "created_at" FROM "artifact" WHERE "question_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "artifact" DROP COLUMN "question_id";