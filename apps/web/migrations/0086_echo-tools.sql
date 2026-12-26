ALTER TYPE "public"."messaging_echo_state" ADD VALUE 'asking' BEFORE 'answered';--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "private_to_user_id" uuid;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "echo_ask" jsonb;--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD COLUMN "echo_services" text[];--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_private_echo" CHECK ("messaging_messages"."echo_state" is not null or ("messaging_messages"."private_to_user_id" is null and "messaging_messages"."echo_ask" is null));--> statement-breakpoint
ALTER TABLE "messaging_messages" ADD CONSTRAINT "messaging_messages_ask_private" CHECK ("messaging_messages"."echo_ask" is null or "messaging_messages"."private_to_user_id" is not null);