CREATE TABLE "messaging_emoji" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"content_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_emoji_name_uq" UNIQUE("tenant_id","name")
);
--> statement-breakpoint
ALTER TABLE "messaging_emoji" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_emoji" ADD CONSTRAINT "messaging_emoji_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_emoji" ADD CONSTRAINT "messaging_emoji_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_emoji_created_by_idx" ON "messaging_emoji" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "messaging_emoji_tenant_isolation" ON "messaging_emoji" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);