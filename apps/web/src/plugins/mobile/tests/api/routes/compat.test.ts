/** `GET /api/hooks/mobile/compat` through the app: public, briefly cacheable, safe when misconfigured. */
import {
  CLIENT_API_VERSION,
  compatResponseSchema,
  compatRoute,
} from '@rocketflare/plugin-mobile/contracts'
import { createTestEnv, json, request } from '@testkit/integration'
import { describe, expect, it } from 'vitest'
import { identity } from '../../../../../../../mobile/identity'

const ask = async (setting?: string, variable = 'MOBILE_MIN_CLIENT_VERSION') => {
  const env = createTestEnv(setting ? { [variable]: setting } : {})
  const res = await request(compatRoute.path, {}, { env })
  expect(res.status).toBe(200)
  return { res, body: compatResponseSchema.parse(await json(res)) }
}

describe('the compat route', () => {
  it('answers without a session, for a minute', async () => {
    const { res, body } = await ask()
    expect(body.server).toBe(CLIENT_API_VERSION)
    expect(res.headers.get('cache-control')).toBe('public, max-age=60')
    expect(res.headers.get('set-cookie')).toBeNull()
  })

  it('answers the minimum this deployment sets', async () => {
    expect((await ask(CLIENT_API_VERSION)).body.minimum).toBe(CLIENT_API_VERSION)
  })

  it('ignores a minimum no phone could meet', async () => {
    expect((await ask('99.0.0')).body).toEqual((await ask()).body)
  })

  it('answers the same two for this app’s own routes', async () => {
    const own = 'MOBILE_MIN_APP_API_VERSION'
    expect((await ask()).body.app?.server).toBe(identity.api)
    expect((await ask(identity.api, own)).body.app?.minimum).toBe(identity.api)
    expect((await ask('99.0.0', own)).body).toEqual((await ask()).body)
  })
})
