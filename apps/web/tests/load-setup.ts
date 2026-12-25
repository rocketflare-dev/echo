/** The load test's database: made and migrated like the suite's, and never emptied. */
import {
  closeTestDatabases,
  ensureTestDatabase,
  runTestMigrations,
  safetyCheck,
} from '@rocketflare/kit-testkit/fixtures/db'
import { applyDbRoles } from '@rocketflare/kit-tools/database/db-roles'

export default async function setup() {
  safetyCheck()
  await ensureTestDatabase()
  await applyDbRoles({ phase: 'role', quiet: true })
  await runTestMigrations()
  await applyDbRoles({ phase: 'grants', quiet: true })
  return closeTestDatabases
}
