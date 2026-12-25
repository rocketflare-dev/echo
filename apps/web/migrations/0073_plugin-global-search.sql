CREATE TABLE "global_search_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"rerank_enabled" boolean DEFAULT false NOT NULL,
	"rerank_base_url" text,
	"rerank_model" text,
	"rerank_api_key_enc" text,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "global_search_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "global_search_settings" ADD CONSTRAINT "global_search_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "global_search_settings" ADD CONSTRAINT "global_search_settings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "global_search_settings_tenant_idx" ON "global_search_settings" USING btree ("tenant_id");--> statement-breakpoint
CREATE POLICY "global_search_settings_tenant_isolation" ON "global_search_settings" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);