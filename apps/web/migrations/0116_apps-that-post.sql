CREATE TABLE "messaging_app_channels" (
	"tenant_id" uuid NOT NULL,
	"app_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"added_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_app_channels_tenant_id_app_id_channel_id_pk" PRIMARY KEY("tenant_id","app_id","channel_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_app_channels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"name" text NOT NULL,
	"picture_version" uuid,
	"picture_type" text,
	"created_by_user_id" uuid,
	"may_notify" boolean DEFAULT false NOT NULL,
	"key_hash" text NOT NULL,
	"key_hint" text NOT NULL,
	"old_key_hash" text,
	"old_key_until" timestamp with time zone,
	"last_posted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_apps_tenant_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "messaging_apps_old_key" CHECK (("messaging_apps"."old_key_hash" is null) = ("messaging_apps"."old_key_until" is null)),
	CONSTRAINT "messaging_apps_picture" CHECK (("messaging_apps"."picture_version" is null) = ("messaging_apps"."picture_type" is null))
);
--> statement-breakpoint
ALTER TABLE "messaging_apps" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_messages" DROP CONSTRAINT "messaging_messages_deleted_empty";--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "app_id" uuid;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "app_key" text;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "app_urgent" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "via_app" text;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "card" jsonb;--> statement-breakpoint
ALTER TABLE "messaging_app_channels" ADD CONSTRAINT "messaging_app_channels_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_app_channels" ADD CONSTRAINT "messaging_app_channels_added_by_user_id_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_app_channels" ADD CONSTRAINT "messaging_app_channels_app_fk" FOREIGN KEY ("tenant_id","app_id") REFERENCES "public"."messaging_apps"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_app_channels" ADD CONSTRAINT "messaging_app_channels_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_apps" ADD CONSTRAINT "messaging_apps_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_apps" ADD CONSTRAINT "messaging_apps_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_app_channels_channel_idx" ON "messaging_app_channels" USING btree ("tenant_id","channel_id");--> statement-breakpoint
CREATE INDEX "messaging_app_channels_added_by_idx" ON "messaging_app_channels" USING btree ("added_by_user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_apps_key_hash_key" ON "messaging_apps" USING btree ("key_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_apps_old_key_hash_key" ON "messaging_apps" USING btree ("old_key_hash");--> statement-breakpoint
CREATE INDEX "messaging_apps_created_by_idx" ON "messaging_apps" USING btree ("created_by_user_id");--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_app_fk" FOREIGN KEY ("tenant_id","app_id") REFERENCES "public"."messaging_apps"("tenant_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_messages_app_key" ON "messaging_messages" USING btree ("tenant_id","app_id","channel_id","app_key") WHERE "messaging_messages"."app_key" is not null;--> statement-breakpoint
CREATE INDEX "messaging_messages_app_urgent_idx" ON "messaging_messages" USING btree ("tenant_id","app_id","created_at") WHERE "messaging_messages"."app_urgent";--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_app_writes" CHECK (("messaging_messages"."app_id" is null and "messaging_messages"."app_key" is null and not "messaging_messages"."app_urgent")
        or ("messaging_messages"."app_id" is not null and "messaging_messages"."author_user_id" is null and "messaging_messages"."echo_state" is null and "messaging_messages"."via_app" is null));--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_deleted_empty" CHECK ("messaging_messages"."deleted_at" is null or ("messaging_messages"."body" = '' and "messaging_messages"."card" is null));--> statement-breakpoint
CREATE POLICY "messaging_app_channels_tenant_isolation" ON "messaging_app_channels" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_apps_tenant_isolation" ON "messaging_apps" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);