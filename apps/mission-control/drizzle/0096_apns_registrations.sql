CREATE TABLE "apns_registration" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"device_token_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"apns_token" text NOT NULL,
	"environment" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "apns_registration_environment_check" CHECK ("apns_registration"."environment" in ('sandbox', 'production')),
	CONSTRAINT "apns_registration_apns_token_check" CHECK ("apns_registration"."apns_token" ~ '^[0-9a-f]+$')
);
--> statement-breakpoint
ALTER TABLE "apns_registration" ADD CONSTRAINT "apns_registration_device_token_id_device_token_id_fk" FOREIGN KEY ("device_token_id") REFERENCES "public"."device_token"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "apns_registration" ADD CONSTRAINT "apns_registration_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "apns_registration_device_token_id_idx" ON "apns_registration" USING btree ("device_token_id");--> statement-breakpoint
CREATE UNIQUE INDEX "apns_registration_apns_token_idx" ON "apns_registration" USING btree ("apns_token");--> statement-breakpoint
CREATE INDEX "apns_registration_user_id_idx" ON "apns_registration" USING btree ("user_id");