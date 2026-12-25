CREATE TABLE "joining_domains" (
	"domain" text PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "joining_domains" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_mentions" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"root_id" uuid,
	"seq" bigint NOT NULL,
	"via_channel" boolean NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_mentions_tenant_id_message_id_user_id_pk" PRIMARY KEY("tenant_id","message_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_mentions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_reactions" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"emoji" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_reactions_tenant_id_message_id_emoji_user_id_pk" PRIMARY KEY("tenant_id","message_id","emoji","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_reactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_thread_members" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"root_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"last_read_seq" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_thread_members_tenant_id_root_id_user_id_pk" PRIMARY KEY("tenant_id","root_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_thread_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_messages" DROP CONSTRAINT "messaging_messages_seq_key";--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "root_id" uuid;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "reply_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "last_reply_seq" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "last_reply_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "joining_domains" ADD CONSTRAINT "joining_domains_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_mentions" ADD CONSTRAINT "messaging_mentions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_mentions" ADD CONSTRAINT "messaging_mentions_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reactions" ADD CONSTRAINT "messaging_reactions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reactions" ADD CONSTRAINT "messaging_reactions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_thread_members" ADD CONSTRAINT "messaging_thread_members_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_thread_members" ADD CONSTRAINT "messaging_thread_members_member_fk" FOREIGN KEY ("tenant_id","channel_id","user_id") REFERENCES "public"."messaging_channel_members"("tenant_id","channel_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "joining_domains_tenant_idx" ON "joining_domains" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "messaging_mentions_user_idx" ON "messaging_mentions" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "messaging_mentions_unread_idx" ON "messaging_mentions" USING btree ("tenant_id","user_id","channel_id") WHERE "messaging_mentions"."read_at" is null;--> statement-breakpoint
CREATE INDEX "messaging_reactions_user_idx" ON "messaging_reactions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "messaging_thread_members_user_idx" ON "messaging_thread_members" USING btree ("tenant_id","user_id","channel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_messages_channel_seq_key" ON "messaging_messages" USING btree ("tenant_id","channel_id","seq") WHERE "messaging_messages"."root_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_messages_thread_seq_key" ON "messaging_messages" USING btree ("tenant_id","channel_id","root_id","seq") WHERE "messaging_messages"."root_id" is not null;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_channel_id_key" UNIQUE("tenant_id","channel_id","id");--> statement-breakpoint
ALTER TABLE "messaging_mentions" ADD CONSTRAINT "messaging_mentions_message_fk" FOREIGN KEY ("tenant_id","channel_id","message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reactions" ADD CONSTRAINT "messaging_reactions_message_fk" FOREIGN KEY ("tenant_id","channel_id","message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_thread_members" ADD CONSTRAINT "messaging_thread_members_root_fk" FOREIGN KEY ("tenant_id","channel_id","root_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_root_fk" FOREIGN KEY ("tenant_id","channel_id","root_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "joining_domains_tenant_isolation" ON "joining_domains" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_mentions_tenant_isolation" ON "messaging_mentions" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_reactions_tenant_isolation" ON "messaging_reactions" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_thread_members_tenant_isolation" ON "messaging_thread_members" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);