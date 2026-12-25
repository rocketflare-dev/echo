CREATE TABLE "messaging_files" (
	"file_id" uuid PRIMARY KEY NOT NULL,
	"tenant_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"message_id" uuid,
	"position" integer DEFAULT 0 NOT NULL,
	"width" integer,
	"height" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "messaging_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "access_group_id" uuid;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "index_due_rev" bigint DEFAULT 0;--> statement-breakpoint
ALTER TABLE "messaging_files" ADD CONSTRAINT "messaging_files_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_files" ADD CONSTRAINT "messaging_files_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_files" ADD CONSTRAINT "messaging_files_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_files" ADD CONSTRAINT "messaging_files_message_fk" FOREIGN KEY ("tenant_id","channel_id","message_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_files_message_idx" ON "messaging_files" USING btree ("tenant_id","message_id");--> statement-breakpoint
CREATE INDEX "messaging_files_channel_idx" ON "messaging_files" USING btree ("tenant_id","channel_id");--> statement-breakpoint
CREATE INDEX "messaging_files_unsent_idx" ON "messaging_files" USING btree ("tenant_id","created_at") WHERE "messaging_files"."message_id" is null;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD CONSTRAINT "messaging_channels_access_group_id_groups_id_fk" FOREIGN KEY ("access_group_id") REFERENCES "public"."groups"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_messages_index_due_idx" ON "messaging_messages" USING btree ("tenant_id","id") WHERE "messaging_messages"."index_due_rev" is not null and "messaging_messages"."root_id" is null;--> statement-breakpoint
CREATE POLICY "messaging_files_tenant_isolation" ON "messaging_files" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);