CREATE TABLE "artifact_object" (
	"service_profile_id" uuid NOT NULL,
	"sha256" text NOT NULL,
	"bytes" integer NOT NULL,
	"media_type" text NOT NULL,
	"object_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_object_service_profile_id_sha256_pk" PRIMARY KEY("service_profile_id","sha256")
);
--> statement-breakpoint
CREATE TABLE "artifact_render" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version_id" uuid NOT NULL,
	"variant_key" text NOT NULL,
	"width" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"overflow_px" integer,
	"failure" text,
	"thumbnail_sha256" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_render_version_variant_width_unique" UNIQUE("version_id","variant_key","width"),
	CONSTRAINT "artifact_render_width_check" CHECK ("artifact_render"."width" in ('compact', 'wide')),
	CONSTRAINT "artifact_render_status_check" CHECK ("artifact_render"."status" in ('pending', 'ok', 'failed'))
);
--> statement-breakpoint
CREATE TABLE "artifact_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"artifact_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"widths" text[] NOT NULL,
	"variants" jsonb NOT NULL,
	"addresses" uuid[] DEFAULT '{}'::uuid[] NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"problems" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_version_artifact_version_unique" UNIQUE("artifact_id","version"),
	CONSTRAINT "artifact_version_status_check" CHECK ("artifact_version"."status" in ('pending', 'accepted', 'rejected'))
);
--> statement-breakpoint
CREATE TABLE "artifact" (
	"id" uuid PRIMARY KEY NOT NULL,
	"service_profile_id" uuid NOT NULL,
	"session_id" text NOT NULL,
	"agent_id" text,
	"question_id" uuid,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"links" jsonb,
	"latest_version" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artifact_kind_check" CHECK ("artifact"."kind" in ('html', 'image', 'markdown', 'mermaid'))
);
--> statement-breakpoint
ALTER TABLE "artifact_object" ADD CONSTRAINT "artifact_object_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact_render" ADD CONSTRAINT "artifact_render_version_id_artifact_version_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."artifact_version"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact_version" ADD CONSTRAINT "artifact_version_artifact_id_artifact_id_fk" FOREIGN KEY ("artifact_id") REFERENCES "public"."artifact"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact" ADD CONSTRAINT "artifact_service_profile_id_service_profile_principal_id_fk" FOREIGN KEY ("service_profile_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artifact" ADD CONSTRAINT "artifact_question_id_agent_question_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."agent_question"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artifact_service_profile_idx" ON "artifact" USING btree ("service_profile_id","updated_at");--> statement-breakpoint
CREATE INDEX "artifact_question_idx" ON "artifact" USING btree ("question_id");