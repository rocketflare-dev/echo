-- Kit 1.24.0: agents may use the organisation's connection for a person with none of their own only
-- where it is shared. What was connected before the upgrade keeps working as it did.
UPDATE "integration_installations"
SET "policy" = "policy" || '{"shareOrganisationAccount": true}'::jsonb
WHERE "integration_id" <> 'mcp' AND NOT ("policy" ? 'shareOrganisationAccount');--> statement-breakpoint
UPDATE "integration_mcp_servers" SET "share_organisation_account" = true WHERE "ownership" = 'both';
