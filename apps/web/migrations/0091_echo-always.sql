CREATE TABLE "messaging_echo_always" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"tool" text NOT NULL,
	"server_id" text NOT NULL,
	"service" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_echo_always_tool_key" UNIQUE("tenant_id","user_id","server_id","tool")
);
--> statement-breakpoint
ALTER TABLE "messaging_echo_always" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_echo_always" ADD CONSTRAINT "messaging_echo_always_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_echo_always" ADD CONSTRAINT "messaging_echo_always_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "messaging_echo_always_tenant_isolation" ON "messaging_echo_always" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);