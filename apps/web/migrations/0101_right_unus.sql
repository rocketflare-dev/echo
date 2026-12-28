CREATE TABLE "messaging_guest_invitations" (
	"tenant_id" uuid NOT NULL,
	"invitation_id" uuid NOT NULL,
	"channel_id" uuid NOT NULL,
	"invited_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "messaging_guest_invitations_tenant_id_invitation_id_channel_id_pk" PRIMARY KEY("tenant_id","invitation_id","channel_id")
);
--> statement-breakpoint
ALTER TABLE "messaging_guest_invitations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "messaging_guest_invitations" ADD CONSTRAINT "messaging_guest_invitations_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_guest_invitations" ADD CONSTRAINT "messaging_guest_invitations_invitation_id_team_invitations_id_fk" FOREIGN KEY ("invitation_id") REFERENCES "public"."team_invitations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_guest_invitations" ADD CONSTRAINT "messaging_guest_invitations_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_guest_invitations" ADD CONSTRAINT "messaging_guest_invitations_channel_fk" FOREIGN KEY ("tenant_id","channel_id") REFERENCES "public"."messaging_channels"("tenant_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "messaging_guest_invitations_channel_idx" ON "messaging_guest_invitations" USING btree ("tenant_id","channel_id");--> statement-breakpoint
CREATE POLICY "messaging_guest_invitations_tenant_isolation" ON "messaging_guest_invitations" AS PERMISSIVE FOR ALL TO "rocketflare_app" USING (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);