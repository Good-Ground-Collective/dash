ALTER TABLE "claude_token_loan" ADD COLUMN "lender_user_id" uuid;--> statement-breakpoint
UPDATE "claude_token_loan" SET "lender_user_id" = "claude_token"."owner_user_id" FROM "claude_token" WHERE "claude_token"."id" = "claude_token_loan"."claude_token_id";--> statement-breakpoint
ALTER TABLE "claude_token_loan" ALTER COLUMN "lender_user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "claude_token" ADD CONSTRAINT "claude_token_id_owner_user_id_unique" UNIQUE("id","owner_user_id");--> statement-breakpoint
ALTER TABLE "claude_token_loan" ADD CONSTRAINT "claude_token_loan_lender_user_id_user_id_fk" FOREIGN KEY ("lender_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_token_loan" ADD CONSTRAINT "claude_token_loan_token_lender_fk" FOREIGN KEY ("claude_token_id","lender_user_id") REFERENCES "public"."claude_token"("id","owner_user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claude_token_loan" DROP CONSTRAINT "claude_token_loan_claude_token_id_claude_token_id_fk";--> statement-breakpoint
DROP INDEX "claude_token_loan_pinned_unique";--> statement-breakpoint
CREATE UNIQUE INDEX "claude_token_loan_lender_pinned_unique" ON "claude_token_loan" USING btree ("agent_profile_id","lender_user_id") WHERE "claude_token_loan"."pinned";
