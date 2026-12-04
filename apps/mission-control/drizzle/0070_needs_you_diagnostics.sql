CREATE TABLE "major_break_decision" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"connection_id" uuid NOT NULL,
	"repository" text NOT NULL,
	"workflow" text NOT NULL,
	"branch" text NOT NULL,
	"run_number" integer NOT NULL,
	"run_url" text NOT NULL,
	"ran_at" timestamp with time zone,
	"outcome" text NOT NULL,
	"reason" text NOT NULL,
	"matched_repository" text,
	"matched_pattern" text,
	"first_decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "major_break_decision_outcome_check" CHECK (("major_break_decision"."outcome" = 'raised' and "major_break_decision"."reason" in ('rule', 'repository_watch')) or ("major_break_decision"."outcome" = 'not_raised' and "major_break_decision"."reason" in ('no_rule', 'repository_ignored', 'too_old', 'already_open', 'in_progress'))),
	CONSTRAINT "major_break_decision_rule_check" CHECK (("major_break_decision"."reason" = 'rule') = ("major_break_decision"."matched_repository" is not null and "major_break_decision"."matched_pattern" is not null) and ("major_break_decision"."matched_repository" is null) = ("major_break_decision"."matched_pattern" is null))
);
--> statement-breakpoint
ALTER TABLE "needs_you_item" ADD COLUMN "resolved_reason" text;--> statement-breakpoint
ALTER TABLE "major_break_decision" ADD CONSTRAINT "major_break_decision_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "major_break_decision" ADD CONSTRAINT "major_break_decision_connection_id_connection_id_fk" FOREIGN KEY ("connection_id") REFERENCES "public"."connection"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "major_break_decision_run_idx" ON "major_break_decision" USING btree ("user_id","connection_id","repository","workflow","run_number","reason");--> statement-breakpoint
CREATE INDEX "major_break_decision_decided_idx" ON "major_break_decision" USING btree ("user_id","decided_at");--> statement-breakpoint
CREATE INDEX "major_break_decision_connection_idx" ON "major_break_decision" USING btree ("connection_id");