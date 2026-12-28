CREATE TABLE "messaging_agreement_settings" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"asks" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_agreement_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_agreement_settings" ADD CONSTRAINT "messaging_agreement_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "messaging_agreement_settings_tenant_isolation" ON "messaging_agreement_settings" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);