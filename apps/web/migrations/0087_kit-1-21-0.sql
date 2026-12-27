ALTER TABLE "chat_tool_approvals" ADD COLUMN "question" jsonb;--> statement-breakpoint
ALTER TABLE "chat_tool_approvals" ADD COLUMN "question_resume" jsonb;--> statement-breakpoint
ALTER TABLE "integration_connections" ADD COLUMN "account_domain" text;