CREATE TYPE "public"."messaging_notify_level" AS ENUM('all', 'mentions', 'muted');--> statement-breakpoint
CREATE TABLE "messaging_notification_settings" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"quiet_start" text,
	"quiet_end" text,
	"quiet_time_zone" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_notification_settings_tenant_id_user_id_pk" PRIMARY KEY("tenant_id","user_id"),
	CONSTRAINT "messaging_notification_settings_quiet" CHECK (num_nulls("messaging_notification_settings"."quiet_start", "messaging_notification_settings"."quiet_end", "messaging_notification_settings"."quiet_time_zone") in (0, 3))
);
--> statement-breakpoint
ALTER TABLE "messaging_notification_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_push_devices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"endpoint" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_push_devices_endpoint_key" UNIQUE("tenant_id","endpoint")
);
--> statement-breakpoint
ALTER TABLE "messaging_push_devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_channel_members" ADD COLUMN "notify" "messaging_notify_level" DEFAULT 'mentions' NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_notification_settings" ADD CONSTRAINT "messaging_notification_settings_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_notification_settings" ADD CONSTRAINT "messaging_notification_settings_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_push_devices" ADD CONSTRAINT "messaging_push_devices_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_push_devices" ADD CONSTRAINT "messaging_push_devices_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_push_devices_user_idx" ON "messaging_push_devices" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE POLICY "messaging_notification_settings_tenant_isolation" ON "messaging_notification_settings" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_push_devices_tenant_isolation" ON "messaging_push_devices" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);