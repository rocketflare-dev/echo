CREATE TYPE "public"."messaging_report_kind" AS ENUM('message', 'echo', 'person');--> statement-breakpoint
CREATE TABLE "messaging_agreements" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"terms_version" text NOT NULL,
	"ai_company" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_agreements_tenant_id_user_id_terms_version_ai_company_pk" PRIMARY KEY("tenant_id","user_id","terms_version","ai_company")
);
--> statement-breakpoint
ALTER TABLE "messaging_agreements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_blocks" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"blocked_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_blocks_tenant_id_user_id_blocked_user_id_pk" PRIMARY KEY("tenant_id","user_id","blocked_user_id"),
	CONSTRAINT "messaging_blocks_not_self" CHECK ("messaging_blocks"."user_id" <> "messaging_blocks"."blocked_user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" "messaging_report_kind" NOT NULL,
	"reason" text NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"reporter_user_id" uuid,
	"about_user_id" uuid,
	"channel_id" uuid,
	"message_id" uuid,
	"message" jsonb,
	"outcome" text,
	"settled_at" timestamp with time zone,
	"settled_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_reports_message_fields" CHECK (("messaging_reports"."kind" = 'person') = ("messaging_reports"."message" is null)),
	CONSTRAINT "messaging_reports_settled" CHECK (("messaging_reports"."outcome" is null) = ("messaging_reports"."settled_at" is null))
);
--> statement-breakpoint
ALTER TABLE "messaging_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_agreements" ADD CONSTRAINT "messaging_agreements_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_agreements" ADD CONSTRAINT "messaging_agreements_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_blocks" ADD CONSTRAINT "messaging_blocks_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_blocks" ADD CONSTRAINT "messaging_blocks_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_blocks" ADD CONSTRAINT "messaging_blocks_blocked_fk" FOREIGN KEY ("tenant_id","blocked_user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reports" ADD CONSTRAINT "messaging_reports_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reports" ADD CONSTRAINT "messaging_reports_reporter_user_id_users_id_fk" FOREIGN KEY ("reporter_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reports" ADD CONSTRAINT "messaging_reports_about_user_id_users_id_fk" FOREIGN KEY ("about_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_reports" ADD CONSTRAINT "messaging_reports_settled_by_user_id_users_id_fk" FOREIGN KEY ("settled_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_blocks_blocked_idx" ON "messaging_blocks" USING btree ("tenant_id","blocked_user_id");--> statement-breakpoint
CREATE INDEX "messaging_reports_list_idx" ON "messaging_reports" USING btree ("tenant_id","settled_at","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_reports_message_key" ON "messaging_reports" USING btree ("tenant_id","reporter_user_id","message_id") WHERE "messaging_reports"."settled_at" is null and "messaging_reports"."message_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "messaging_reports_person_key" ON "messaging_reports" USING btree ("tenant_id","reporter_user_id","about_user_id") WHERE "messaging_reports"."settled_at" is null and "messaging_reports"."kind" = 'person';--> statement-breakpoint
CREATE POLICY "messaging_agreements_tenant_isolation" ON "messaging_agreements" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_blocks_tenant_isolation" ON "messaging_blocks" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_reports_tenant_isolation" ON "messaging_reports" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);