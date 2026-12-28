CREATE TABLE "messaging_presence" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"active_until" timestamp with time zone,
	"hidden" boolean DEFAULT false NOT NULL,
	"status_emoji" text,
	"status_text" text,
	"status_until" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_presence_tenant_id_user_id_pk" PRIMARY KEY("tenant_id","user_id"),
	CONSTRAINT "messaging_presence_hidden" CHECK (not "messaging_presence"."hidden" or "messaging_presence"."active_until" is null)
);
--> statement-breakpoint
ALTER TABLE "messaging_presence" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_presence" ADD CONSTRAINT "messaging_presence_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_presence" ADD CONSTRAINT "messaging_presence_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "messaging_presence_tenant_isolation" ON "messaging_presence" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);