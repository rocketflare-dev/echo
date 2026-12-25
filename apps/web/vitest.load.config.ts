/**
 * `pnpm load`: Echo at 500 people a workspace (docs/app/performance/). Never part of the gate. It
 * runs over its own local database, one for each profile, which is seeded once and then kept.
 */
import { defineConfig } from 'vitest/config'
import { PROFILE } from './tests/messaging/load/profiles'
import base from './vitest.config'

for (const name of ['DATABASE_URL', 'APP_DATABASE_URL']) {
  const url = new URL(process.env[name] ?? '')
  url.pathname = `/echo_load_${PROFILE}_test`
  process.env[name] = url.toString()
}

const api = (
  base as { test: { projects: { test?: { name?: string }; resolve?: object }[] } }
).test.projects.find(project => project.test?.name === 'api')

export default defineConfig({
  resolve: api?.resolve,
  test: {
    globals: true,
    watch: false,
    fsModuleCache: false,
    pool: 'forks',
    environment: 'node',
    globalSetup: ['./tests/test-app.ts', './tests/messaging/load/setup.ts'],
    setupFiles: [
      './tests/test-app.ts',
      '../../packages/kit-testkit/src/setup/api-setup.ts',
      './tests/shared-setup.ts',
    ],
    include: ['tests/messaging/load/*.load.ts'],
    testTimeout: 180_000,
    hookTimeout: 900_000,
  },
})
