CREATE TABLE "messaging_chat_facts" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"on" boolean NOT NULL,
	"changed_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_chat_facts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_fact_reading" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"read_seq" bigint DEFAULT 0 NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_fact_reading_tenant_id_channel_id_place_id_pk" PRIMARY KEY("tenant_id","channel_id","place_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_fact_reading" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_fact_stretches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"first_seq" bigint NOT NULL,
	"last_seq" bigint NOT NULL,
	"asked_by_user_id" uuid,
	"asked" boolean DEFAULT false NOT NULL,
	"document_id" uuid,
	"lines" jsonb NOT NULL,
	"due_rev" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_fact_stretches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_chat_facts" ADD CONSTRAINT "messaging_chat_facts_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_chat_facts" ADD CONSTRAINT "messaging_chat_facts_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_fact_reading" ADD CONSTRAINT "messaging_fact_reading_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_fact_reading" ADD CONSTRAINT "messaging_fact_reading_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_fact_stretches" ADD CONSTRAINT "messaging_fact_stretches_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_fact_stretches" ADD CONSTRAINT "messaging_fact_stretches_asked_by_user_id_users_id_fk" FOREIGN KEY ("asked_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_fact_stretches" ADD CONSTRAINT "messaging_fact_stretches_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_fact_stretches" ADD CONSTRAINT "messaging_fact_stretches_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_fact_reading_due_idx" ON "messaging_fact_reading" USING btree ("tenant_id","last_message_at") WHERE "messaging_fact_reading"."unread" > 0;--> statement-breakpoint
CREATE INDEX "messaging_fact_stretches_place_idx" ON "messaging_fact_stretches" USING btree ("tenant_id","channel_id","place_id","first_seq");--> statement-breakpoint
CREATE INDEX "messaging_fact_stretches_document_idx" ON "messaging_fact_stretches" USING btree ("tenant_id","document_id");--> statement-breakpoint
CREATE INDEX "messaging_fact_stretches_due_idx" ON "messaging_fact_stretches" USING btree ("tenant_id","id") WHERE "messaging_fact_stretches"."due_rev" is not null;--> statement-breakpoint
CREATE POLICY "messaging_chat_facts_tenant_isolation" ON "messaging_chat_facts" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_fact_reading_tenant_isolation" ON "messaging_fact_reading" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_fact_stretches_tenant_isolation" ON "messaging_fact_stretches" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);