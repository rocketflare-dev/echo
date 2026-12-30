ALTER TABLE "messaging_messages" DROP CONSTRAINT "messaging_messages_app_fk";
--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_app_fk" FOREIGN KEY ("tenant_id","app_id") REFERENCES "public"."messaging_apps"("tenant_id","id") ON DELETE cascade ON UPDATE no action;