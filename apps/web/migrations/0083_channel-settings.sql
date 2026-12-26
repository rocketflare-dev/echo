CREATE TABLE "messaging_placed_members" (
	"tenant_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_placed_members_tenant_id_user_id_pk" PRIMARY KEY("tenant_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_placed_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "echo_context" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "is_starting" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD COLUMN "picture_file_id" uuid;--> statement-breakpoint
ALTER TABLE "messaging_placed_members" ADD CONSTRAINT "messaging_placed_members_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_placed_members" ADD CONSTRAINT "messaging_placed_members_person_fk" FOREIGN KEY ("tenant_id","user_id") REFERENCES "public"."tenant_users"("tenant_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD CONSTRAINT "messaging_channels_picture_file_id_files_id_fk" FOREIGN KEY ("picture_file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_channels" ADD CONSTRAINT "messaging_channels_starting" CHECK (not "messaging_channels"."is_starting" or "messaging_channels"."kind" = 'public');--> statement-breakpoint
CREATE POLICY "messaging_placed_members_tenant_isolation" ON "messaging_placed_members" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);--> statement-breakpoint
INSERT INTO "messaging_placed_members" ("tenant_id", "user_id") SELECT "tenant_id", "user_id" FROM "tenant_users" ON CONFLICT DO NOTHING;
