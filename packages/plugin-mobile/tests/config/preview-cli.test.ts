/** `mobile preview`: what it reads from the checkout, whom it asks, and what it prints. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { CommandContext } from '@rocketflare/kit-cli/plugins/api'
import { verifyState } from '@rocketflare/kit-sdk/secrets'
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { runMobilePreview } from '../../src/cli/index'
import { pairingLink, previewProjectSchema, readCode, showCode } from '../../src/contracts/preview'
import { PREVIEW_PURPOSE } from '../../src/preview-proof'

const root = mkdtempSync(path.join(tmpdir(), 'mobile-preview-'))
afterAll(() => rmSync(root, { recursive: true }))
const KEY = 'a-key-only-this-machine-has-0123456789'
const CODE = 'ABCD2345EFGH'
const colors = Object.fromEntries(
  ['background', 'surface', 'text', 'muted', 'line', 'brand', 'onBrand', 'danger'].map(name => [
    name,
    '#102030',
  ])
)
const file = (name: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
  writeFileSync(path.join(root, name), text)
}
const mobileConfig = (over: object = {}) =>
  file(
    'apps/mobile/mobile.config.ts',
    `import type { Nothing } from './not-there'
console.log('noise')
export const mobile = { ...${JSON.stringify({ name: 'Orders', origin: 'https://x.example', scheme: 'orders', colors, nativeRoutes: {}, ...over })}, notificationLinks: { a: () => null } } satisfies object as Nothing`
  )

let out: string
let warned: string
let asked: { url: string; signed: string }[]
let answer: (url: string) => Response | Error
let address: string

const run = () =>
  runMobilePreview(
    {
      out: { data: (_: unknown, human: () => string) => (out += human()) },
      log: { warn: (line: string) => (warned += line) },
      fetch: async (url: string, init: RequestInit) => {
        asked.push({ url, ...JSON.parse(String(init.body)) })
        const res = answer(url)
        if (res instanceof Error) throw res
        return res
      },
    } as unknown as CommandContext,
    { cwd: root, env: {} }
  )

beforeEach(() => {
  rmSync(path.join(root, 'apps'), { recursive: true, force: true })
  file('pnpm-lock.yaml', '')
  file('apps/web/.dev.vars', `OAUTH_ENCRYPTION_KEY="${KEY}"\nDEV_PORT=3190\n`)
  mobileConfig()
  out = ''
  warned = ''
  asked = []
  address = 'http://localhost:3190'
  answer = () => Response.json({ code: CODE, address, seconds: 60 })
})

describe('mobile preview', () => {
  it('signs what mobile.config.ts says of the app, without its origin or scheme', async () => {
    await run()
    expect(asked.map(a => a.url)).toEqual(['http://localhost:3190/api/hooks/mobile/preview/start'])
    const sent = await verifyState(
      { OAUTH_ENCRYPTION_KEY: KEY },
      PREVIEW_PURPOSE,
      asked[0]?.signed ?? ''
    )
    expect(sent).toEqual({ name: 'Orders', colors, nativeRoutes: {}, pages: [] })
  })

  it('prints the address and the code, and how to reach a phone over USB', async () => {
    await run()
    expect(out).toContain('ABCD-2345-EFGH')
    expect(out).toContain('adb reverse tcp:3190 tcp:3190')
    expect(warned).toBe('')
  })

  it('asks the server on this machine when a tunnel runs, and warns about it', async () => {
    file('apps/web/.dev.vars.tunnel', '')
    address = 'https://dev.example.com'
    await run()
    expect(asked.map(a => new URL(a.url).host)).toEqual(['localhost:3000'])
    expect(out).toContain('https://dev.example.com')
    expect(warned).toContain('sign in as anyone')
  })

  it('says why there is no code', async () => {
    answer = () => new Error('refused')
    await expect(run()).rejects.toThrow('Nothing answers on port 3190')
    answer = () => new Response('', { status: 404 })
    await expect(run()).rejects.toThrow('not a development server')
    answer = () => new Response('', { status: 403 })
    await expect(run()).rejects.toThrow('another project')
  })

  it('names the setting Preview cannot use', async () => {
    mobileConfig({ colors: { ...colors, brand: 'tomato' } })
    await expect(run()).rejects.toThrow('colors.brand: must be a colour like #1a2b3c')
    expect(asked).toEqual([])
  })
})

describe('what a project may say of itself', () => {
  const project = { name: 'Orders', colors, nativeRoutes: {}, pages: [] }
  const takes = (over: object) => previewProjectSchema.safeParse({ ...project, ...over }).success

  it.each([
    ['a name that reads backwards', { name: 'Orders\u202Egro.elpmaxe' }],
    ['a name with something invisible in it', { name: 'Ord\u200Bers' }],
    ['a name on two lines', { name: 'Orders\nhttps://bank.example' }],
    ['a name that fills the screen', { name: 'O'.repeat(61) }],
    ['a page on another site', { pages: [{ label: 'Home', path: '//evil.example' }] }],
    ['a page with a scheme', { pages: [{ label: 'Home', path: 'javascript:alert(1)' }] }],
    ['a screen outside the app', { nativeRoutes: { '/a': 'other-app://x' } }],
    [
      'more routes than anyone has',
      { nativeRoutes: Object.fromEntries(Array.from({ length: 51 }, (_, i) => [`/r${i}`, '/a'])) },
    ],
  ])('refuses %s', (_, over) => {
    expect(takes({})).toBe(true)
    expect(takes(over)).toBe(false)
  })

  it('keeps an address or a scheme out of what is read', () => {
    const read = previewProjectSchema.parse({
      ...project,
      origin: 'https://x.example',
      scheme: 'x',
    })
    expect(read).toEqual(project)
  })
})

describe('a code', () => {
  it('is read however a person types it', () => {
    expect(readCode('abcd-2345 efgh')).toBe(CODE)
    expect(readCode('OIL0-0000-0000')).toBe('011000000000')
    expect(showCode(CODE)).toBe('ABCD-2345-EFGH')
    for (const wrong of ['', 'ABCD-2345', 'ABCD-2345-EFGU']) expect(readCode(wrong)).toBeNull()
  })

  it('travels in a link that no web server is sent', () => {
    expect(pairingLink('https://dev.example.com/x', CODE)).toBe(
      `rocketflare-preview://pair?to=https%3A%2F%2Fdev.example.com&code=${CODE}`
    )
  })
})
