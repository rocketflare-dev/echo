/** `desktop doctor`: each check over facts written by hand, so no Rust is needed. */
import { describe, expect, it } from 'vitest'
import { DEFAULT_ICON, type Facts, runChecks } from '../../src/doctor/checks'

const palette = { background: '#fff', text: '#000', muted: '#666', brand: '#05a', onBrand: '#fff' }
const settings = {
  name: 'Acme',
  scheme: 'acme',
  id: 'com.acme.desktop',
  version: '1.0.0',
  origin: 'https://app.acme.test',
  colors: { light: palette, dark: palette },
  updates: { url: 'https://acme.test/latest.json', publicKey: 'key' },
}
const ME = 'Developer ID Application: Acme (TEAM123456)'
const good: Facts = {
  platform: 'darwin',
  kit: { version: '1.19.0', wants: '>=1.18.0' },
  rust: '1.96.1',
  systemTools: null,
  config: { value: settings },
  identity: { name: 'Acme', scheme: 'acme' },
  icon: 'their-own',
  signing: {
    macIdentity: ME,
    macCertificates: [`1) 0A1B "${ME}"`],
    canNotarise: true,
    hasUpdateKey: true,
    signsWindows: false,
  },
}
const bad = (change: Partial<Facts>, options?: { release: boolean }) =>
  runChecks({ ...good, ...change }, options)
    .filter(check => check.status !== 'ok')
    .map(({ id, status }) => `${id} ${status}`)

describe('desktop doctor', () => {
  it('finds nothing wrong where nothing is', () => {
    expect(bad({}, { release: true })).toEqual([])
  })

  it.each<[string, Partial<Facts>, string]>([
    ['an older kit', { kit: { version: '1.17.0', wants: '>=1.18.0' } }, 'kit failed'],
    ['no kit version', { kit: { version: null, wants: '>=1.18.0' } }, 'kit failed'],
    ['no Rust', { rust: null }, 'rust failed'],
    ['an old Rust', { rust: '1.80.0' }, 'rust failed'],
    ['no build tools', { systemTools: 'Missing.' }, 'system failed'],
    ['settings that do not load', { config: { error: 'Unexpected token' } }, 'config failed'],
    [
      'a scheme the server does not know',
      { identity: { name: 'Acme', scheme: 'other' } },
      'config failed',
    ],
  ])('stops a build for %s', (_name, change, expected) => {
    expect(bad(change)).toEqual([expected])
  })

  it.each<[string, Partial<Facts>, string]>([
    ['the icon it came with', { icon: DEFAULT_ICON }, 'own'],
    [
      'the id it came with',
      { config: { value: { ...settings, id: 'com.example.acme-desktop' } } },
      'own',
    ],
    [
      'a server on this machine',
      { config: { value: { ...settings, origin: 'http://localhost:3000' } } },
      'own',
    ],
    ['no certificate', { signing: { ...good.signing, macIdentity: '-' } }, 'signing'],
    [
      'a certificate of another kind',
      { signing: { ...good.signing, macIdentity: 'Apple Development: A' } },
      'signing',
    ],
    [
      'a certificate that is not on this Mac',
      { signing: { ...good.signing, macCertificates: [] } },
      'signing',
    ],
    ['an unsigned Windows installer', { platform: 'win32' }, 'signing'],
    ['no way to notarise', { signing: { ...good.signing, canNotarise: false } }, 'signing'],
    ['no update key', { signing: { ...good.signing, hasUpdateKey: false } }, 'updates'],
    ['no updates', { config: { value: { ...settings, updates: undefined } } }, 'updates'],
  ])('warns of %s, and fails a release for it', (_name, change, id) => {
    expect(bad(change)).toEqual([`${id} warning`])
    expect(bad(change, { release: true })).toEqual([`${id} failed`])
  })

  it('asks for a certificate on a Mac only', () => {
    const signing = { ...good.signing, macIdentity: null, canNotarise: false }
    expect(bad({ platform: 'linux', signing }, { release: true })).toEqual([])
  })
})
