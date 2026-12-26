CREATE TABLE "chat_runs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stop_requested_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "chat_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenant_departure_keys" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"key_enc" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tenant_departure_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tenant_erased_departures" (
	"tenant_id" uuid NOT NULL,
	"address_hash" text NOT NULL,
	"departed_at" timestamp with time zone NOT NULL,
	CONSTRAINT "tenant_erased_departures_tenant_id_address_hash_pk" PRIMARY KEY("tenant_id","address_hash")
);
--> statement-breakpoint
ALTER TABLE "tenant_erased_departures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "context_kind" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "context_ref" jsonb;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "context_key" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "context_hint" jsonb;--> statement-breakpoint
ALTER TABLE "messages" ADD COLUMN "stop_reason" text;--> statement-breakpoint
ALTER TABLE "chat_tool_approvals" ADD COLUMN "card" jsonb;--> statement-breakpoint
ALTER TABLE "chat_tool_approvals" ADD COLUMN "card_state" text;--> statement-breakpoint
ALTER TABLE "email_outbox" ADD COLUMN "from_name" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_kind" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_host" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_tenant_id" uuid;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_role" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_plugin_id" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_invited_by_user_id" uuid;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_invited_as" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_description" text;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_profile" jsonb;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD COLUMN "intent_profile_nonce_hash" text;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD COLUMN "site_host" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "external_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "chat_runs" ADD CONSTRAINT "chat_runs_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_runs" ADD CONSTRAINT "chat_runs_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_departure_keys" ADD CONSTRAINT "tenant_departure_keys_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_erased_departures" ADD CONSTRAINT "tenant_erased_departures_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "chat_runs_tenant_conversation_idx" ON "chat_runs" USING btree ("tenant_id","conversation_id");--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD CONSTRAINT "magic_link_tokens_intent_tenant_id_tenants_id_fk" FOREIGN KEY ("intent_tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD CONSTRAINT "magic_link_tokens_intent_invited_by_user_id_users_id_fk" FOREIGN KEY ("intent_invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "magic_link_tokens_intent_idx" ON "magic_link_tokens" USING btree ("intent_tenant_id","intent_invited_by_user_id") WHERE "magic_link_tokens"."intent_kind" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD CONSTRAINT "magic_link_tokens_intent_check" CHECK (CASE "magic_link_tokens"."intent_kind"
        WHEN 'sign_in' THEN num_nulls("magic_link_tokens"."intent_host", "magic_link_tokens"."intent_tenant_id") = 0 AND num_nonnulls("magic_link_tokens"."intent_role", "magic_link_tokens"."intent_plugin_id", "magic_link_tokens"."intent_invited_by_user_id", "magic_link_tokens"."intent_invited_as", "magic_link_tokens"."intent_profile", "magic_link_tokens"."intent_profile_nonce_hash") = 0
        WHEN 'register' THEN num_nulls("magic_link_tokens"."intent_host", "magic_link_tokens"."intent_tenant_id", "magic_link_tokens"."intent_role", "magic_link_tokens"."intent_plugin_id") = 0 AND num_nonnulls("magic_link_tokens"."intent_invited_by_user_id", "magic_link_tokens"."intent_invited_as") = 0 AND ("magic_link_tokens"."intent_profile" IS NULL OR "magic_link_tokens"."intent_profile_nonce_hash" IS NOT NULL)
        WHEN 'invite' THEN num_nulls("magic_link_tokens"."intent_host", "magic_link_tokens"."intent_tenant_id", "magic_link_tokens"."intent_role", "magic_link_tokens"."intent_plugin_id", "magic_link_tokens"."intent_invited_by_user_id", "magic_link_tokens"."intent_invited_as") = 0 AND num_nonnulls("magic_link_tokens"."intent_profile", "magic_link_tokens"."intent_profile_nonce_hash") = 0
        ELSE num_nonnulls("magic_link_tokens"."intent_kind", "magic_link_tokens"."intent_host", "magic_link_tokens"."intent_tenant_id", "magic_link_tokens"."intent_role", "magic_link_tokens"."intent_plugin_id", "magic_link_tokens"."intent_invited_by_user_id", "magic_link_tokens"."intent_invited_as", "magic_link_tokens"."intent_profile", "magic_link_tokens"."intent_profile_nonce_hash") = 0
      END);--> statement-breakpoint
ALTER TABLE "magic_link_tokens" ADD CONSTRAINT "magic_link_tokens_description_check" CHECK ("magic_link_tokens"."intent_description" IS NULL OR "magic_link_tokens"."intent_kind" IS NOT DISTINCT FROM 'invite');--> statement-breakpoint
CREATE POLICY "chat_runs_tenant_isolation" ON "chat_runs" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_departure_keys_tenant_isolation" ON "tenant_departure_keys" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tenant_erased_departures_tenant_isolation" ON "tenant_erased_departures" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);