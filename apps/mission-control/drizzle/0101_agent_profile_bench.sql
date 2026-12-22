CREATE TABLE "agent_profile_bench" (
	"agent_profile_id" uuid NOT NULL,
	"bench_id" uuid NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	CONSTRAINT "agent_profile_bench_agent_profile_id_bench_id_pk" PRIMARY KEY("agent_profile_id","bench_id")
);
--> statement-breakpoint
ALTER TABLE "agent_profile_bench" ADD CONSTRAINT "agent_profile_bench_agent_profile_id_agent_profile_id_fk" FOREIGN KEY ("agent_profile_id") REFERENCES "public"."agent_profile"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agent_profile_bench" ADD CONSTRAINT "agent_profile_bench_bench_id_service_profile_principal_id_fk" FOREIGN KEY ("bench_id") REFERENCES "public"."service_profile"("principal_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agent_profile_bench_default_unique" ON "agent_profile_bench" USING btree ("agent_profile_id") WHERE "agent_profile_bench"."is_default";