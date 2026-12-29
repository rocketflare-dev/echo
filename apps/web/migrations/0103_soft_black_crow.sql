CREATE TYPE "public"."messaging_answer_state" AS ENUM('shown', 'helped', 'not_helpful', 'closed');--> statement-breakpoint
CREATE TYPE "public"."messaging_decision_state" AS ENUM('suggested', 'recorded', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."messaging_home_kind" AS ENUM('promise', 'waiting', 'asked', 'mention', 'direct');--> statement-breakpoint
CREATE TABLE "messaging_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"state" "messaging_decision_state" NOT NULL,
	"decided_at" timestamp with time zone NOT NULL,
	"words" text,
	"recorded_by_user_id" uuid,
	"replaces_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_decisions_message_key" UNIQUE("tenant_id","channel_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_decisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_earlier_answers" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"answer_channel_id" uuid NOT NULL,
	"answer_message_id" uuid NOT NULL,
	"state" "messaging_answer_state" DEFAULT 'shown' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_earlier_answers_tenant_id_message_id_pk" PRIMARY KEY("tenant_id","message_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_earlier_answers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_home_items" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"kind" "messaging_home_kind" NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid NOT NULL,
	"done_at" timestamp with time zone,
	"settled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_home_items_tenant_id_user_id_message_id_kind_pk" PRIMARY KEY("tenant_id","user_id","message_id","kind")
);
--> statement-breakpoint
ALTER TABLE "messaging_home_items" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_notice_reading" (
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"place_id" uuid NOT NULL,
	"read_seq" bigint DEFAULT 0 NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_notice_reading_tenant_id_channel_id_place_id_pk" PRIMARY KEY("tenant_id","channel_id","place_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_notice_reading" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_noticing" (
	"tenant_id" uuid PRIMARY KEY NOT NULL,
	"decisions" boolean DEFAULT true NOT NULL,
	"earlier_answers" boolean DEFAULT true NOT NULL,
	"changed_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_noticing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "messaging_own_noticing" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"home" boolean DEFAULT true NOT NULL,
	"earlier_answers" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_own_noticing_tenant_id_user_id_pk" PRIMARY KEY("tenant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_own_noticing" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_decisions" ADD CONSTRAINT "messaging_decisions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_decisions" ADD CONSTRAINT "messaging_decisions_recorded_by_user_id_users_id_fk" FOREIGN KEY ("recorded_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_decisions" ADD CONSTRAINT "messaging_decisions_message_fk" FOREIGN KEY ("tenant_id","channel_id","message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_earlier_answers" ADD CONSTRAINT "messaging_earlier_answers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_earlier_answers" ADD CONSTRAINT "messaging_earlier_answers_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_earlier_answers" ADD CONSTRAINT "messaging_earlier_answers_question_fk" FOREIGN KEY ("tenant_id","channel_id","message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_earlier_answers" ADD CONSTRAINT "messaging_earlier_answers_answer_fk" FOREIGN KEY ("tenant_id","answer_channel_id","answer_message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_home_items" ADD CONSTRAINT "messaging_home_items_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_home_items" ADD CONSTRAINT "messaging_home_items_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_home_items" ADD CONSTRAINT "messaging_home_items_message_fk" FOREIGN KEY ("tenant_id","channel_id","message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_notice_reading" ADD CONSTRAINT "messaging_notice_reading_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_notice_reading" ADD CONSTRAINT "messaging_notice_reading_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_noticing" ADD CONSTRAINT "messaging_noticing_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_noticing" ADD CONSTRAINT "messaging_noticing_changed_by_user_id_users_id_fk" FOREIGN KEY ("changed_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_own_noticing" ADD CONSTRAINT "messaging_own_noticing_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_own_noticing" ADD CONSTRAINT "messaging_own_noticing_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_decisions_list_idx" ON "messaging_decisions" USING btree ("tenant_id","channel_id","state","decided_at");--> statement-breakpoint
CREATE INDEX "messaging_decisions_recorded_by_idx" ON "messaging_decisions" USING btree ("recorded_by_user_id");--> statement-breakpoint
CREATE INDEX "messaging_earlier_answers_user_idx" ON "messaging_earlier_answers" USING btree ("tenant_id","user_id","created_at");--> statement-breakpoint
CREATE INDEX "messaging_earlier_answers_answer_idx" ON "messaging_earlier_answers" USING btree ("tenant_id","answer_channel_id","answer_message_id");--> statement-breakpoint
CREATE INDEX "messaging_home_items_message_idx" ON "messaging_home_items" USING btree ("tenant_id","channel_id","message_id");--> statement-breakpoint
CREATE INDEX "messaging_notice_reading_due_idx" ON "messaging_notice_reading" USING btree ("tenant_id","last_message_at") WHERE "messaging_notice_reading"."unread" > 0;--> statement-breakpoint
CREATE POLICY "messaging_decisions_tenant_isolation" ON "messaging_decisions" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_earlier_answers_tenant_isolation" ON "messaging_earlier_answers" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_home_items_tenant_isolation" ON "messaging_home_items" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_notice_reading_tenant_isolation" ON "messaging_notice_reading" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_noticing_tenant_isolation" ON "messaging_noticing" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "messaging_own_noticing_tenant_isolation" ON "messaging_own_noticing" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);