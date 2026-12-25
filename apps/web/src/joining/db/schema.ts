/**
 * Which workspace a company's people join. `domain` is the key across every workspace, so two can never
 * hold the same one. Imported relatively: drizzle-kit resolves no tsconfig path.
 */
import {
  tenantIsolation,
  tenantRef,
  tenants,
  timestamps,
} from '@rocketflare/kit-sdk/schema-symbols'
import { index, pgTable, text } from 'drizzle-orm/pg-core'

export const joiningDomains = pgTable(
  'joining_domains',
  {
    /** Lower-cased (`companyDomainOf`). */
    domain: text('domain').primaryKey(),
    tenantId: tenantRef(tenants),
    ...timestamps(),
  },
  table => [
    index('joining_domains_tenant_idx').on(table.tenantId),
    tenantIsolation('joining_domains'),
  ]
)
