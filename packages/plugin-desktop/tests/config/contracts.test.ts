/** What the Rust half and this one both hold, and the versions a server answers. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { compatFor } from '../../src/compat'
import { CLIENT_API_VERSION, compatVerdict } from '../../src/contracts/client-api'
import { FRAME_CALL } from '../../src/contracts/frame'
import { OPEN_EVENT } from '../../src/contracts/notify'
import { RETURN_LINK, SIGNED_IN_PATH } from '../../src/contracts/return-link'
import { signedInPage } from '../../src/signed-in-page'

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8')

describe('the app and the server', () => {
  // The same cases run in `engine/src/versions.rs`.
  it.each(JSON.parse(read('tests/versions.json')) as [string, string, string, string][])(
    'app %s, server %s, minimum %s: %s',
    (app, server, minimum, verdict) => {
      expect(compatVerdict(app, { server, minimum })).toBe(verdict)
    }
  )

  it('hold the same addresses and event names', () => {
    const signIn = read('engine/src/sign_in.rs')
    expect(signIn).toContain(`"${new URL(RETURN_LINK).pathname}"`)
    expect(signIn).toContain(`"${SIGNED_IN_PATH}"`)
    expect(read('engine/src/windows.rs')).toContain(`"${OPEN_EVENT}"`)
  })

  it('both know the call for a frame of another site', () => {
    expect(read('engine/src/bridge.rs')).toContain(`"${FRAME_CALL}" =>`)
  })

  it.each([
    [undefined, '0.0.0'],
    [CLIENT_API_VERSION, CLIENT_API_VERSION],
    ['99.0.0', '0.0.0'],
    ['one', '0.0.0'],
  ])('a minimum of %s answers %s', (setting, minimum) => {
    expect(compatFor(setting).response).toEqual({ server: CLIENT_API_VERSION, minimum })
  })

  it('finishes signing in on a page with no script of its own', () => {
    expect(signedInPage()).not.toContain('<script')
  })
})
