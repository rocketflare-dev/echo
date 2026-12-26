/** Apple's check of the disk image, against a notary that says what it is told to. */
import { describe, expect, it } from 'vitest'
import { notarizeImage, notaryLogin, type Run } from '../../src/build/notarize'

/** `answer`: what the notary says. `staples`: whether putting the ticket in works. */
function mac(answer: string, { staples = true, done = false } = {}) {
  const asked: string[] = []
  let ticket = done
  const run: Run = (_command, [tool = '', what = '']) => {
    asked.push(what)
    if (what === 'staple') ticket = staples
    if (what === 'validate') return { ok: ticket, out: '' }
    return { ok: true, out: tool === 'notarytool' && what === 'log' ? 'the reason' : answer }
  }
  return { asked, notarize: () => notarizeImage('Acme.dmg', ['--key', 'k'], run) }
}
const said = (status: string) => JSON.stringify({ id: 'one', status })

describe('the disk image', () => {
  it('is checked, and has its ticket', () => {
    const { asked, notarize } = mac(said('Accepted'))
    expect(notarize()).toBeNull()
    expect(asked).toEqual(['validate', 'submit', 'staple', 'validate'])
  })

  it('is not sent twice', () => {
    const { asked, notarize } = mac('', { done: true })
    expect(notarize()).toBeNull()
    expect(asked).toEqual(['validate'])
  })

  it.each([
    ['is refused, with the reason', mac(said('Invalid')), 'the reason'],
    ['gets no answer', mac('no network'), 'no network'],
    [
      'is accepted and the ticket does not go in',
      mac(said('Accepted'), { staples: false }),
      'ticket',
    ],
  ])('fails when it %s', (_name, { notarize }, words) => {
    expect(notarize()).toContain(words)
  })
})

it('signs in to the notary with either set of names, whole', () => {
  const key = { APPLE_API_KEY: 'K', APPLE_API_ISSUER: 'I', APPLE_API_KEY_PATH: '/k.p8' }
  expect(notaryLogin(key)).toEqual(['--key', '/k.p8', '--key-id', 'K', '--issuer', 'I'])
  expect(notaryLogin({ APPLE_ID: 'a', APPLE_PASSWORD: 'p', APPLE_TEAM_ID: 't' })).toContain(
    '--team-id'
  )
  expect(notaryLogin({ ...key, APPLE_API_KEY_PATH: undefined })).toBeNull()
  expect(notaryLogin({ APPLE_ID: 'a', APPLE_PASSWORD: 'p' })).toBeNull()
})
