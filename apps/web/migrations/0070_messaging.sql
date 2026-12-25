CREATE TYPE "public"."messaging_channel_kind" AS ENUM('public', 'private', 'dm');--> statement-breakpoint
CREATE TABLE "messaging_channel_members" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_channel_members_tenant_id_channel_id_user_id_pk" PRIMARY KEY("tenant_id","channel_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_channel_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_channels" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" "messaging_channel_kind" NOT NULL,
	"name" text,
	"dm_key" text,
	"created_by_user_id" uuid,
	"last_seq" bigint DEFAULT 0 NOT NULL,
	"last_rev" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_channels_tenant_id_key" UNIQUE("tenant_id","id"),
	CONSTRAINT "messaging_channels_kind_fields" CHECK (("messaging_channels"."kind" = 'dm') = ("messaging_channels"."name" is null) and ("messaging_channels"."kind" = 'dm') = ("messaging_channels"."dm_key" is not null))
);
--> statement-breakpoint
ALTER TABLE "messaging_channels" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"author_user_id" uuid,
	"client_id" uuid NOT NULL,
	"seq" bigint NOT NULL,
	"rev" bigint NOT NULL,
	"body" text NOT NULL,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_messages_seq_key" UNIQUE("tenant_id","channel_id","seq"),
	CONSTRAINT "messaging_messages_client_key" UNIQUE("tenant_id","channel_id","author_user_id","client_id"),
	CONSTRAINT "messaging_messages_deleted_empty" CHECK ("messaging_messages"."deleted_at" is null or "messaging_messages"."body" = '')
);
--> statement-breakpoint
ALTER TABLE "messaging_messages" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_channel_members" ADD CONSTRAINT "messaging_channel_members_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channel_members" ADD CONSTRAINT "messaging_channel_members_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channel_members" ADD CONSTRAINT "messaging_channel_members_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD CONSTRAINT "messaging_channels_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD CONSTRAINT "messaging_channels_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_author_user_id_users_id_fk" FOREIGN KEY ("author_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_channel_members_user_idx" ON "messaging_channel_members" USING btree ("tenant_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_channels_public_name_key" ON "messaging_channels" USING btree ("tenant_id","name") WHERE "messaging_channels"."kind" = 'public';--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_channels_dm_key" ON "messaging_channels" USING btree ("tenant_id","dm_key");--> statement-breakpoint
CREATE INDEX "messaging_messages_rev_idx" ON "messaging_messages" USING btree ("tenant_id","channel_id","rev");--> statement-breakpoint
CREATE POLICY "messaging_channel_members_tenant_isolation" ON "messaging_channel_members" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_channels_tenant_isolation" ON "messaging_channels" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_messages_tenant_isolation" ON "messaging_messages" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);