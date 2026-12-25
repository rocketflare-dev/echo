ALTER TABLE "messaging_files" ADD COLUMN "name" text;--> statement-breakpoint
UPDATE "messaging_files" SET "name" = "files"."filename" FROM "files" WHERE "files"."id" = "messaging_files"."file_id";--> statement-breakpoint
ALTER TABLE "messaging_files" ALTER COLUMN "name" SET NOT NULL;
