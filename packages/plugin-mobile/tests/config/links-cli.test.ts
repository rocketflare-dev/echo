/** `mobile links`: what a phone is told, and whether the deployed app says it. */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { runMobileLinks } from '../../src/cli/index'
import { readFacts } from '../../src/doctor/facts'
import { withVerifiedReturn } from '../../src/expo/return-link'

const PRINT = Array(32).fill('AB').join(':')
const root = mkdtempSync(path.join(tmpdir(), 'mobile-links-'))
const served = (file: string) => path.join(root, 'apps/web/src/ui/public', file)
const app = (identity: object, ids: object) => {
  writeFileSync(
    path.join(root, 'apps/mobile/identity.ts'),
    `export const identity = ${JSON.stringify({ scheme: 'acme', ...identity })}\n`
  )
  writeFileSync(
    path.join(root, 'apps/mobile/mobile.config.ts'),
    `export const mobile = { scheme: 'acme', origin: 'https://app.acme.com' }\nexport const ids = ${JSON.stringify({ android: 'com.acme.crm', ios: 'com.acme.ios', ...ids })}\n`
  )
}
const run = (check = false, fetch?: typeof globalThis.fetch) =>
  runMobileLinks({ out: { data() {}, text() {} }, fetch } as never, { cwd: root, env: {}, check })

beforeAll(() => {
  mkdirSync(path.join(root, 'apps/mobile'), { recursive: true })
  mkdirSync(served('.'), { recursive: true })
  writeFileSync(path.join(root, 'pnpm-lock.yaml'), 'importers: {}\n')
  writeFileSync(served('_headers'), '/*\n  X-Frame-Options: DENY\n')
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

it('refuses ids no phone would match', async () => {
  app({}, {})
  await expect(run()).rejects.toThrow('Neither')
  app({}, { androidCertificates: [PRINT.toLowerCase()], appleTeam: 'acme' })
  await expect(run()).rejects.toThrow(/fingerprint[\s\S]*appleTeam/)
})

it('writes both files once, and the doctor then finds them right', async () => {
  app(
    { verifiedOrigins: ['https://app.acme.com'] },
    { androidCertificates: [PRINT], appleTeam: 'ABCDE12345' }
  )
  expect((await readFacts(root, {})).links?.stale).toHaveLength(2)
  await run()
  await run()
  const [android] = JSON.parse(readFileSync(served('.well-known/assetlinks.json'), 'utf8'))
  expect(android.target).toEqual({
    namespace: 'android_app',
    package_name: 'com.acme.crm',
    sha256_cert_fingerprints: [PRINT],
  })
  const apple = JSON.parse(readFileSync(served('.well-known/apple-app-site-association'), 'utf8'))
  expect(apple.webcredentials.apps).toEqual(['ABCDE12345.com.acme.ios'])
  expect(apple.applinks.details[0].components).toEqual([{ '/': '/api/hooks/mobile/return' }])
  expect(readFileSync(served('_headers'), 'utf8')).toBe(
    '/*\n  X-Frame-Options: DENY\n\n/.well-known/apple-app-site-association\n  Content-Type: application/json\n'
  )
  expect((await readFacts(root, {})).links?.stale).toEqual([])
})

it('checks what the deployed app answers', async () => {
  const answer = (change: ResponseInit = {}, body?: string) =>
    (async (url: string) =>
      new Response(body ?? readFileSync(served(new URL(url).pathname), 'utf8'), {
        headers: { 'Content-Type': 'application/json' },
        ...change,
      })) as unknown as typeof fetch
  expect(await run(true, answer())).toBe(true)
  expect(await run(true, answer({ status: 301 }))).toBe(false)
  expect(await run(true, answer({ headers: { 'Content-Type': 'text/html' } }))).toBe(false)
  expect(await run(true, answer({}, '[]'))).toBe(false)
})

it('claims the link in a build for a verified server only', () => {
  const verifiedOrigins = ['https://app.acme.com']
  const claimed = withVerifiedReturn(
    { android: {}, ios: {} } as Parameters<typeof withVerifiedReturn>[0],
    { origin: 'https://app.acme.com', verifiedOrigins }
  )
  expect(claimed.android?.intentFilters?.[0]).toMatchObject({
    autoVerify: true,
    data: [{ scheme: 'https', host: 'app.acme.com', path: '/api/hooks/mobile/return' }],
  })
  expect(claimed.ios?.associatedDomains).toEqual([
    'webcredentials:app.acme.com',
    'applinks:app.acme.com',
  ])
  expect(withVerifiedReturn({}, { origin: 'http://localhost:3000', verifiedOrigins })).toEqual({})
})
