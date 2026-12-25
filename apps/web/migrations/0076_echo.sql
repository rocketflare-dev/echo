CREATE TYPE "public"."messaging_echo_state" AS ENUM('thinking', 'answered', 'failed', 'limit');--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "echo_state" "messaging_echo_state";--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "echo_question_id" uuid;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "echo_source_ids" uuid[];--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_echo_question_fk" FOREIGN KEY ("tenant_id","channel_id","echo_question_id") REFERENCES "public"."messaging_messages"("tenant_id","channel_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_echo_question_key" UNIQUE("tenant_id","channel_id","echo_question_id");--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_echo_whole" CHECK (("messaging_messages"."echo_state" is null) = ("messaging_messages"."echo_question_id" is null) and ("messaging_messages"."echo_state" is null or "messaging_messages"."author_user_id" is null));