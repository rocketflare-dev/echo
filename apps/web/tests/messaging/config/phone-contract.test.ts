/**
 * What the phone app says to the server is all in `apps/mobile/contract.ts`. That a change there or here
 * breaks no installed app is checked beside the plugin (`app-contract.test.ts`).
 */
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { appContractProblems, type ShapeRecord } from '@rocketflare/plugin-mobile/testing'
import { fileUrl, shownUrl } from '@rocketflare/shared/files/index'
import { describe, expect, it } from 'vitest'
import { contract } from '../../../../mobile/contract'
import recorded from '../../../../mobile/contract.shapes.json' with { type: 'json' }
import { originalOf, routes, to } from '../../../../mobile/src/server/routes'
import { gantryRouter } from '../../../src/gantry/server/routes'
import { messagingRouter } from '../../../src/messaging/server/routes'
import { idOf } from './phone'

const root = fileURLToPath(new URL('../../../../mobile/', import.meta.url))
const sources = readdirSync(`${root}src`, { recursive: true, encoding: 'utf8' })
  .filter(path => /\.tsx?$/.test(path))
  .map(path => ({ path, text: readFileSync(`${root}src/${path}`, 'utf8') }))
const using = (pattern: RegExp) =>
  sources.flatMap(({ path, text }) => (pattern.test(text) ? [path] : [])).sort()

describe('every request of the phone app is declared', () => {
  it('R6: an address is written in one file only, and a request is given one of those', () => {
    expect(sources.length).toBeGreaterThan(80)
    // Not in a comment, nor in the name of a file: in quotes.
    expect(using(/['"`]\/api\b/)).toEqual(['server/routes.ts'])
    // These two take an `Address`, which only `to` makes; the third a file's, checked below.
    expect(using(/\bapi\s*\.\s*request\b/)).toEqual([
      'conversation/OutboxProvider.tsx',
      'conversation/useConversation.ts',
    ])
    expect(using(/\bapi\s*\.\s*(download|stream)\b/)).toEqual(['files/device.ts'])
    expect(using(/\bapi\s*\.\s*call\b/)).toEqual([])
    expect(using(/\bfetch\(|XMLHttpRequest/)).toEqual([])
    expect(using(/\bas Address\b/)).toEqual(['server/routes.ts'])
    // Whatever else it calls by contract is one of the declared.
    for (const { path, text } of sources)
      for (const [, what = ''] of text.matchAll(/\bapi\s*\.\s*ask\(\s*([\w.]+)/g))
        expect([path, what]).toEqual([path, expect.stringMatching(/^routes\.\w+$/)])
  })

  it('R6: the addresses of files that come with a message are declared ones', () => {
    const id = idOf(7)
    const file = { id, contentType: 'image/png', sizeBytes: 2_000_000 }
    const small = to(routes.thumbnail, { id })
    expect([fileUrl(id), shownUrl(file)]).toEqual([to(routes.file, { id }), small])
    // For a server from before small copies.
    expect(originalOf(small)).toBe(fileUrl(id))
    expect(originalOf(fileUrl(id))).toBeNull()
  })

  it('R6: the server has every one of Echo’s own routes they name', () => {
    const shape = (path: string) => path.replace(/:\w+/g, ':')
    const missingOf = (root: string, router: { routes: { method: string; path: string }[] }) => {
      const has = new Set(router.routes.map(({ method, path }) => shape(`${method} ${path}`)))
      const own = Object.values(routes).filter(route => route.path.startsWith(`${root}/`))
      expect(own.length).toBeGreaterThan(8)
      return own
        .filter(({ method, path }) => !has.has(shape(`${method} ${path.replace(root, '')}`)))
        .map(({ method, path }) => `${method} ${path}`)
    }
    const missing = [
      ...missingOf('/api/messaging', messagingRouter),
      ...missingOf('/api/gantry', gantryRouter),
    ]
    if (missing.length > 0)
      expect.fail(
        `Installed phone apps call these, and the server has them no more:\n  ${missing.join('\n  ')}\nPut each back beside what replaces it, for 90 days: docs/app/mobile.md`
      )
  })

  it('R6: every live event it reads is declared', () => {
    const read = sources.find(({ path }) => path === 'conversations/live.ts')?.text ?? ''
    const named = new Set([...read.matchAll(/MESSAGING_(\w+)_ENTITY/g)].map(match => match[1]))
    expect([...named].sort()).toEqual([
      'CHANGED',
      'CHANNELS',
      'ECHO_STEPS',
      'PRESENCE',
      'THREADS',
      'TYPING',
    ])
    expect(Object.keys(contract.events ?? {}).sort()).toEqual([
      'messaging:changed',
      'messaging:changes.:id',
      'messaging:channels',
      'messaging:echo-steps',
      'messaging:presence',
      'messaging:threads',
      'messaging:typing',
    ])
    expect(using(/entity\.changed/)).toEqual(['conversations/live.ts'])
  })
})

describe('a change that would break an installed app', () => {
  const record = recorded as unknown as ShapeRecord
  type Shapes = Record<string, any>
  const now = (): Shapes => structuredClone(record.routes)
  const check = (change: (shapes: Shapes) => void) => {
    const shapes = now()
    change(shapes)
    return appContractProblems(record, shapes as ShapeRecord['routes'], record.version)
  }
  const message = (shapes: Shapes) => shapes.messages.response.properties.items.items
  const dropField = (shape: Shapes, name: string) => {
    delete shape.properties[name]
    shape.required = shape.required.filter((one: string) => one !== name)
  }

  it.each<[string, (shapes: Shapes) => void]>([
    ['a field of a message goes', s => dropField(message(s), 'body')],
    [
      'a field is renamed',
      s => {
        const shape = message(s)
        shape.properties.text = shape.properties.body
        dropField(shape, 'body')
        shape.required.push('text')
      },
    ],
    ['a field may be null', s => (message(s).properties.body.type = ['string', 'null'])],
    ['a kind of channel is added', s => s.channel.response.properties.kind.enum.push('group')],
    ['sending demands more', s => s['message.send'].body.required.push('rootId')],
    ['a route goes', s => delete s['thread.read']],
    ['a route moves', s => (s.typing.path = '/api/messaging/typing/:id')],
    ['an event loses a number', s => dropField(s['live.messaging:threads'].response, 'seq')],
  ])('R6: is refused when %s', (_name, change) => {
    expect(check(change).breaks).toContain('90 days')
  })

  it('R6: a new optional field, or a new event, is not', () => {
    const { breaks, added } = check(s => {
      message(s).properties.poll = { type: 'string' }
      s['live.messaging:polls'] = s['live.messaging:threads']
    })
    expect(breaks).toBeNull()
    expect(added).toContain('messages: response')
    expect(added).toContain('live.messaging:polls: a new route')
  })
})
