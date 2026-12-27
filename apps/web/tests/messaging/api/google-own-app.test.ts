/**
 * A workspace's own Google client, saved in Settings where the server has none: an admin can turn
 * Google on and each person can sign in with it. Pins the kit edit in `describeIntegration`.
 */
import type { IntegrationOverviewResponse } from '@rocketflare/kit-contracts/integrations'
import {
  createTestEnv,
  json,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { expect, it } from 'vitest'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { workspace } = conversation(db)
const env = createTestEnv({
  FEATURES_ENABLED: 'integrations',
  OAUTH_ENCRYPTION_KEY: 'testkit-integrations-key-0123456789-abcdefghijklmnopqrstuvwxyz',
})
const api = (who: Person, method: string, path: string, body?: unknown) =>
  request(`/api/integrations${path}`, { method, headers: who.headers }, { env, json: body })
const googleOf = async (who: Person) =>
  (await json<IntegrationOverviewResponse>(await api(who, 'GET', ''))).items.find(
    i => i.integration.id === 'google'
  )

it('is available once saved, for that workspace alone, and signs people in when turned on', async () => {
  const w = await workspace()
  const other = await workspace()
  expect((await googleOf(w.admin))?.integration.available).toBe(false)

  const ownApp = { clientId: 'our-client', clientSecret: 'our-secret' }
  const saved = await api(w.admin, 'PUT', '/google/installation', { appMode: 'own_app', ownApp })
  expect(saved.status).toBe(200)
  expect(await googleOf(w.admin)).toMatchObject({
    integration: { available: true },
    installation: { enabled: false },
  })
  expect((await googleOf(other.admin))?.integration.available).toBe(false)

  expect((await api(w.admin, 'PUT', '/google/installation', { enabled: true })).status).toBe(200)
  const start = await api(w.ann, 'POST', '/google/connections', { method: 'oauth2', owner: 'user' })
  expect(start.status).toBe(200)
  const { url } = await json<{ url: string }>(start)
  expect(new URL(url).searchParams.get('client_id')).toBe('our-client')
})
