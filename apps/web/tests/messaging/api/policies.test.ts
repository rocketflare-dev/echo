/**
 * The policies and each person's agreement to them: the public addresses, who is asked, and what asks again.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import { scriptDecisions } from '@rocketflare/kit-testkit/fixtures/ai'
import {
  createTestEnv,
  json,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import {
  type Agreement,
  agreementSchema,
  agreementSettingSchema,
  policiesSchema,
  type SetAgreementSetting,
} from '@rocketflare/shared/policies/index'
import { eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import { messagingAgreements } from '@/messaging/db/schema'
import { conversation, type Person } from './conversation'

const db = setupTestDatabase()
const { workspace, person, call } = conversation(db)
type Env = ReturnType<typeof createTestEnv>

const SETTINGS = {
  PRIVACY_POLICY_URL: 'https://policies.example.test/privacy',
  TERMS_URL: 'https://policies.example.test/terms',
  DELETE_ACCOUNT_URL: 'https://policies.example.test/delete',
  TERMS_VERSION: '2026-01-01',
  ANTHROPIC_API_KEY: '',
  EMBEDDINGS_API_KEY: '',
}
const settings = (more: Record<string, string> = {}) => createTestEnv({ ...SETTINGS, ...more })

const PATH = '/api/messaging/agreement'
const read = async (who: Person, env: Env = settings()): Promise<Agreement> => {
  const res = await call(who, 'GET', PATH, undefined, env)
  expect(res.status).toBe(200)
  return agreementSchema.parse(await json(res))
}
const accept = (who: Person, shown: Agreement, env: Env = settings()) =>
  call(
    who,
    'PUT',
    PATH,
    { termsVersion: shown.termsVersion, aiCompany: shown.aiCompany, terms: true, ai: true },
    env
  )
const rows = (tenantId: string) =>
  db.select().from(messagingAgreements).where(eq(messagingAgreements.tenantId, tenantId))

const aiConfig = (
  tenantId: string,
  scope: 'chat' | 'embeddings',
  provider: 'openai' | 'openai_compatible',
  baseUrl: string | null = null
) =>
  db.insert(allTables(db).aiConfigs).values({
    tenantId,
    scope,
    provider,
    baseUrl,
    label: scope,
    model: 'a-model',
    isDefault: true,
  })

describe('the public policy addresses', () => {
  it('R2 are the deployment’s own, read without signing in', async () => {
    const res = await request('/api/policies', {}, { env: settings() })
    expect(res.status).toBe(200)
    expect(policiesSchema.parse(await json(res))).toEqual({
      privacyUrl: SETTINGS.PRIVACY_POLICY_URL,
      termsUrl: SETTINGS.TERMS_URL,
      deleteAccountUrl: SETTINGS.DELETE_ACCOUNT_URL,
    })
  })

  it('R2 are blank for a copy that sets none', async () => {
    const env = settings({ PRIVACY_POLICY_URL: '', TERMS_URL: '', DELETE_ACCOUNT_URL: '' })
    const res = await request('/api/policies', {}, { env })
    expect(await json(res)).toEqual({ privacyUrl: null, termsUrl: null, deleteAccountUrl: null })
  })
})

describe('a person’s agreement', () => {
  it('R1 needs a session, and a visiting platform admin is asked nothing', async () => {
    const { tenantId } = await workspace()
    expect((await request(PATH, {}, { env: settings() })).status).toBe(401)
    const visitor = await person(tenantId, 'support', true)
    const res = await call(visitor, 'GET', PATH, undefined, settings())
    expect(res.status).toBe(403)
    expect(await json(res)).toMatchObject({ statusCode: 403, code: 'not_a_member' })
    const shown = { termsVersion: '2026-01-01', aiCompany: 'Cloudflare' } as Agreement
    expect((await accept(visitor, shown)).status).toBe(403)
    expect(await rows(tenantId)).toEqual([])
  })

  it('R1 is asked once, of terms and AI company apart', async () => {
    const { tenantId, ann } = await workspace()
    const first = await read(ann)
    expect(first).toMatchObject({
      needed: true,
      agreedBefore: false,
      termsVersion: '2026-01-01',
      aiCompany: 'Cloudflare',
    })

    const oneOnly = await call(
      ann,
      'PUT',
      PATH,
      { termsVersion: first.termsVersion, aiCompany: first.aiCompany, terms: true, ai: false },
      settings()
    )
    expect(oneOnly.status).toBe(400)

    const done = await accept(ann, first)
    expect(done.status).toBe(200)
    expect(agreementSchema.parse(await json(done)).needed).toBe(false)
    expect((await read(ann)).needed).toBe(false)
    // Twice over is the same one agreement.
    expect((await accept(ann, first)).status).toBe(200)
    expect(await rows(tenantId)).toHaveLength(1)
  })

  it('R1 one person’s or one workspace’s answer is not another’s', async () => {
    const a = await workspace()
    const b = await workspace()
    await accept(a.ann, await read(a.ann))
    expect((await read(a.ben)).needed).toBe(true)
    expect((await read(b.ann)).needed).toBe(true)
    expect(await rows(b.tenantId)).toEqual([])
  })

  it('R2 nobody is asked anything where neither the server nor the workspace has terms', async () => {
    const { ann } = await workspace()
    expect((await read(ann, settings({ TERMS_URL: '' }))).needed).toBe(false)
  })

  it('R1 new terms ask again, and the old ones are refused', async () => {
    const { ann } = await workspace()
    const first = await read(ann)
    await accept(ann, first)
    const later = settings({ TERMS_VERSION: '2026-06-01' })
    expect(await read(ann, later)).toMatchObject({ needed: true, agreedBefore: true })
    const stale = await accept(ann, first, later)
    expect(stale.status).toBe(409)
    expect(await json(stale)).toMatchObject({ statusCode: 409, code: 'agreement_changed' })
    expect((await read(ann, later)).needed).toBe(true)
  })

  it('R1 another AI company asks again, and names both where indexing is another’s', async () => {
    const { tenantId, ann, ben } = await workspace()
    const first = await read(ann)
    await accept(ann, first)

    const anthropic = settings({ ANTHROPIC_API_KEY: 'sk-test' })
    const changed = await read(ann, anthropic)
    expect(changed).toMatchObject({ needed: true, aiCompany: 'Anthropic and Cloudflare' })
    expect((await accept(ann, first, anthropic)).status).toBe(409)

    // The workspace's own choices come before the deployment's.
    await aiConfig(tenantId, 'chat', 'openai')
    await aiConfig(tenantId, 'embeddings', 'openai')
    expect((await read(ben, anthropic)).aiCompany).toBe('OpenAI and Cloudflare')
    expect((await read(ann, anthropic)).needed).toBe(true)
  })

  it('R1 an endpoint of the workspace’s own is named by its address', async () => {
    const { tenantId, ann } = await workspace()
    await aiConfig(tenantId, 'chat', 'openai_compatible', 'https://models.example.test/v1')
    expect((await read(ann)).aiCompany).toBe('models.example.test and Cloudflare')
  })
})

describe('a workspace’s own links, and its switch for asking', () => {
  const SETTING = `${PATH}/setting`
  const TERMS = 'https://acme.example.test/terms'
  const PRIVACY = 'https://acme.example.test/privacy'
  /** A copy of Echo that sets no addresses of its own. */
  const BLANK = settings({ TERMS_URL: '', PRIVACY_POLICY_URL: '' })
  const put = (who: Person, change: unknown, env = settings()) =>
    call(who, 'PUT', SETTING, change, env)
  const set = async (who: Person, change: SetAgreementSetting, env = settings()) => {
    const res = await put(who, change, env)
    expect(res.status).toBe(200)
    return agreementSettingSchema.parse(await json(res))
  }
  const get = async (who: Person, env = settings()) =>
    agreementSettingSchema.parse(await json(await call(who, 'GET', SETTING, undefined, env)))

  it('a new workspace starts with the server’s links and asks, and may have its own', async () => {
    const a = await workspace()
    const b = await workspace()
    const admin = await person(a.tenantId, 'admin')
    const defaults = { privacyUrl: SETTINGS.PRIVACY_POLICY_URL, termsUrl: SETTINGS.TERMS_URL }
    const start = { asks: true, privacyUrl: null, termsUrl: null, defaults }
    expect(await get(admin)).toEqual(start)
    expect(await read(a.ann)).toMatchObject({ needed: true, policies: defaults })

    expect(await set(admin, { termsUrl: TERMS })).toEqual({ ...start, termsUrl: TERMS })
    expect(await read(a.ann)).toMatchObject({
      needed: true,
      policies: { privacyUrl: defaults.privacyUrl, termsUrl: TERMS },
    })
    expect(await read(b.ann)).toMatchObject({ needed: true, policies: defaults })

    await set(admin, { termsUrl: null, asks: false })
    expect((await read(a.ann)).needed).toBe(false)
    expect((await read(b.ann)).needed).toBe(true)
  })

  it('where the server has none, is off until the workspace adds a terms link', async () => {
    const { tenantId, ann } = await workspace()
    const admin = await person(tenantId, 'admin')
    expect((await get(admin, BLANK)).asks).toBe(false)
    const early = await put(admin, { asks: true }, BLANK)
    expect(early.status).toBe(409)
    expect(await json(early)).toMatchObject({ code: 'terms_needed' })
    expect((await set(admin, { privacyUrl: PRIVACY }, BLANK)).asks).toBe(false)
    expect((await read(ann, BLANK)).needed).toBe(false)
    expect((await set(admin, { termsUrl: TERMS }, BLANK)).asks).toBe(true)
    expect((await read(ann, BLANK)).needed).toBe(true)
  })

  it('an owner turns it off and on again, and what was agreed is kept', async () => {
    const { tenantId, ann, ben } = await workspace()
    const owner = await person(tenantId, 'owner')
    await set(owner, { termsUrl: TERMS })
    expect((await accept(ann, await read(ann))).status).toBe(200)
    expect((await set(owner, { asks: false })).asks).toBe(false)
    expect((await read(ben)).needed).toBe(false)
    await set(owner, { asks: true })
    expect((await read(ann)).needed).toBe(false)
    expect((await read(ben)).needed).toBe(true)
  })

  it('another terms link asks again', async () => {
    const { tenantId, ann } = await workspace()
    const owner = await person(tenantId, 'owner')
    await set(owner, { termsUrl: TERMS })
    await accept(ann, await read(ann))
    await set(owner, { privacyUrl: PRIVACY })
    expect((await read(ann)).needed).toBe(false)
    await set(owner, { termsUrl: `${TERMS}/2` })
    expect(await read(ann)).toMatchObject({ needed: true, agreedBefore: true })
  })

  it('takes web addresses only', async () => {
    const { tenantId } = await workspace()
    const owner = await person(tenantId, 'owner')
    for (const termsUrl of ['javascript:alert(1)', 'terms', ''])
      expect((await put(owner, { termsUrl })).status).toBe(400)
  })

  it('is not a member’s or a visiting platform admin’s to read or change', async () => {
    const { tenantId, ann } = await workspace()
    for (const who of [ann, await person(tenantId, 'support', true)]) {
      expect((await call(who, 'GET', SETTING, undefined, settings())).status).toBe(403)
      expect((await put(who, { asks: false })).status).toBe(403)
    }
    expect((await read(ann)).needed).toBe(true)
  })
})

// Last in the file: `scriptDecisions` answers for whatever comes after it.
it('names TypeSafe where it is the decision model, since it judges what is said in public channels', async () => {
  const { ann } = await workspace()
  scriptDecisions(() => ({}))
  expect((await read(ann)).aiCompany).toContain('TypeSafe')
})
