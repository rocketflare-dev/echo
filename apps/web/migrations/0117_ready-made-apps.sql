ALTER TABLE "messaging_apps" ADD COLUMN "service" text;--> statement-breakpoint
ALTER TABLE "messaging_apps" ADD COLUMN "events" jsonb DEFAULT '[]'::jsonb NOT NULL;