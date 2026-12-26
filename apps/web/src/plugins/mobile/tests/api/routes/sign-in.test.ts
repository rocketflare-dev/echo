/**
 * Who `/auth/native` lets in: this repository's phone app everywhere, the Preview app on a development
 * server, and nobody else. Without the first, nobody can sign in on a phone.
 */
import {
  PREVIEW_IDENTITY,
  RETURN_PATH,
  returnLink,
  verifiedReturnLink,
} from '@rocketflare/plugin-mobile/contracts'
import { createTestEnv, request } from '@testkit/integration'
import { expect, it } from 'vitest'
import { identity } from '../../../../../../../mobile/identity'

const statusFor = async (redirect_uri: string, APP_ENV: string | undefined) => {
  const query = new URLSearchParams({
    redirect_uri,
    challenge: 'c'.repeat(43),
    state: 's'.repeat(32),
  })
  const env = { ...createTestEnv(), APP_ENV } as ReturnType<typeof createTestEnv>
  return (await request(`/auth/native?${query}`, { redirect: 'manual' }, { env })).status
}

const APP = returnLink(identity.scheme)
/** Once there is a link only this app can open, its scheme signs nobody in outside development. */
const [VERIFIED] = (identity.verifiedOrigins ?? []).map(verifiedReturnLink)
const PREVIEW = returnLink(PREVIEW_IDENTITY.scheme)

it.each([
  ['the app, released', VERIFIED ?? APP, 'production', 302],
  ['the app by its scheme, released', APP, 'production', VERIFIED ? 400 : 302],
  ['the app, in development', APP, 'development', 302],
  ['Preview, in development', PREVIEW, 'development', 302],
  ['Preview, in production', PREVIEW, 'production', 400],
  ['Preview, in staging', PREVIEW, 'staging', 400],
  ['Preview, on a server that does not say what it is', PREVIEW, undefined, 400],
  ['another app', 'somebody-else://auth', 'development', 400],
])('%s', async (_name, link, env, status) => {
  expect(await statusFor(link, env)).toBe(status)
})

it('a browser the phone did not take to the app says so, and never the code', async () => {
  const res = await request(`${RETURN_PATH}?code=one-time&state=s`, {}, { env: createTestEnv() })
  expect(res.status).toBe(200)
  expect(res.headers.get('cache-control')).toBe('no-store')
  const page = await res.text()
  expect(page).toContain('did not open')
  expect(page).not.toContain('one-time')
})
