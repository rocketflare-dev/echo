ALTER TABLE "messaging_agreement_settings" ADD COLUMN "privacy_url" text;--> statement-breakpoint
ALTER TABLE "messaging_agreement_settings" ADD COLUMN "terms_url" text;--> statement-breakpoint
ALTER TABLE "messaging_agreement_settings" ADD COLUMN "terms_version" text DEFAULT '' NOT NULL;