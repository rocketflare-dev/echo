CREATE TABLE "messaging_channel_bars" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"removed_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_channel_bars_tenant_id_channel_id_user_id_pk" PRIMARY KEY("tenant_id","channel_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_channel_bars" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_channel_members" ADD COLUMN "may_upload" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "is_community" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "community_slug" text;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "community_about" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "community_open" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_channel_bars" ADD CONSTRAINT "messaging_channel_bars_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channel_bars" ADD CONSTRAINT "messaging_channel_bars_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channel_bars" ADD CONSTRAINT "messaging_channel_bars_removed_by_user_id_users_id_fk" FOREIGN KEY ("removed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channel_bars" ADD CONSTRAINT "messaging_channel_bars_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_channels_community_slug_key" ON "messaging_channels" USING btree ("community_slug");--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD CONSTRAINT "messaging_channels_community" CHECK ("messaging_channels"."is_community" = ("messaging_channels"."community_slug" is not null) and (not "messaging_channels"."is_community" or "messaging_channels"."kind" = 'private'));--> statement-breakpoint
CREATE POLICY "messaging_channel_bars_tenant_isolation" ON "messaging_channel_bars" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);