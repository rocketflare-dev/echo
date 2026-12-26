CREATE TYPE "public"."messaging_echo_record_kind" AS ENUM('question', 'edit', 'answer');--> statement-breakpoint
CREATE TABLE "messaging_echo_oversight" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"turned_on_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_echo_oversight" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_echo_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"thread_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"kind" "messaging_echo_record_kind" NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_echo_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_echo_oversight" ADD CONSTRAINT "messaging_echo_oversight_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_echo_oversight" ADD CONSTRAINT "messaging_echo_oversight_turned_on_by_user_id_users_id_fk" FOREIGN KEY ("turned_on_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_echo_records" ADD CONSTRAINT "messaging_echo_records_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_echo_records" ADD CONSTRAINT "messaging_echo_records_oversight_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."messaging_echo_oversight"("tenant_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_echo_records" ADD CONSTRAINT "messaging_echo_records_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_echo_records_thread_idx" ON "messaging_echo_records" USING btree ("tenant_id","user_id","thread_id");--> statement-breakpoint
CREATE INDEX "messaging_echo_records_message_idx" ON "messaging_echo_records" USING btree ("tenant_id","message_id");--> statement-breakpoint
CREATE POLICY "messaging_echo_oversight_tenant_isolation" ON "messaging_echo_oversight" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_echo_records_tenant_isolation" ON "messaging_echo_records" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);