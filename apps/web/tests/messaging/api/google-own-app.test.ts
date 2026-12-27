/**
 * A workspace's own Google client, saved in Settings where the server has none: an admin can turn
 * Google on and each person can sign in with it. Pins the kit edit in `describeIntegration`, and the one
 * that lets a person choose for the tools of their own connection.
 */
import type { IntegrationOverviewResponse } from '@rocketflare/kit-contracts/integrations'
import { allTables } from '@rocketflare/kit-sdk/db'
import {
  createTestEnv,
  json,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { eq } from 'drizzle-orm'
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

it('lets each person choose for the tools of their own Google account, and for no one else’s', async () => {
  const w = await workspace()
  const ownApp = { clientId: 'our-client', clientSecret: 'our-secret' }
  await api(w.admin, 'PUT', '/google/installation', { appMode: 'own_app', ownApp })
  await api(w.admin, 'PUT', '/google/installation', { enabled: true })
  const { integrationInstallations: installations, integrationConnections } = allTables(db)
  const [installation] = await db
    .select()
    .from(installations)
    .where(eq(installations.tenantId, w.tenantId))
  const connect = (who: Person) =>
    db.insert(integrationConnections).values({
      tenantId: w.tenantId,
      installationId: installation?.id,
      integrationId: 'google',
      ownerType: 'user',
      ownerUserId: who.id,
      label: 'Google',
    } as never)
  const choose = (who: Person, approval: string | null) =>
    api(who, 'PUT', '/google/my-tools', { tools: [{ name: 'calendar.create_event', approval }] })
  const createEvent = async (who: Person) =>
    (await googleOf(who))?.declaredTools?.tools.find(t => t.name === 'calendar.create_event')

  await connect(w.ann)
  expect((await choose(w.ben, 'allow')).status).toBe(404)
  await connect(w.ben)
  // Asking first is only where it starts.
  expect(await createEvent(w.ann)).toMatchObject({ approval: 'ask', mine: null })
  expect((await choose(w.ann, 'allow')).status).toBe(204)
  expect(await createEvent(w.ann)).toMatchObject({ approval: 'ask', mine: 'allow' })
  expect(await createEvent(w.ben)).toMatchObject({ approval: 'ask', mine: null })

  const off = { policy: { tools: { 'calendar.create_event': { approval: 'off' } } } }
  expect((await api(w.admin, 'PUT', '/google/installation', off)).status).toBe(200)
  expect((await choose(w.ben, 'allow')).status).toBe(400)
})
