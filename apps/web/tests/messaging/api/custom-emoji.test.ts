/**
 * The workspace's own emoji (`@rocketflare/shared/custom-emoji`) over the real app, with Slack faked at
 * `fetch`. A test's name starts with the rule it proves.
 */
import { tenantUsers } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  json,
  linkUserToTenant,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import {
  addedEmojiSchema,
  CUSTOM_EMOJI_ENTITY,
  CUSTOM_EMOJI_MAX,
  customEmojiListSchema,
  EMOJI_MAX_BYTES,
  EMOJI_MEMBERS_ONLY,
  EMOJI_NOT_YOURS,
  SLACK_REFUSED,
  SLACK_UNREACHABLE,
  slackEmojiListSchema,
} from '@rocketflare/shared/custom-emoji/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { messageSchema } from '@rocketflare/shared/messages/index'
import { EMOJI_UNKNOWN } from '@rocketflare/shared/reactions/index'
import { and, eq } from 'drizzle-orm'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { messagingEmoji } from '@/messaging/db/schema'
import { conversation, type Person, told } from './conversation'

const db = setupTestDatabase()
const t = conversation(db)

type Env = ReturnType<typeof createTestEnv>
type World = Awaited<ReturnType<typeof t.workspace>>

let a: World
let b: World
let guest: Person
beforeAll(async () => {
  a = await t.workspace()
  b = await t.workspace()
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, a.tenantId, GUEST_ROLE as 'member')
  guest = {
    id: user.id,
    name: user.name,
    headers: sessionCookieHeader(await createTestSession(db, user.id, a.tenantId)),
  }
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const API = '/api/messaging/emoji'
const TOKEN = `xoxp-${'7'.repeat(24)}`
const HOST = 'https://emoji.slack-edge.com/T1'

const gif = (size = 32) => {
  const bytes = new Uint8Array(size)
  bytes.set(new TextEncoder().encode('GIF89a'))
  return bytes
}
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64')
const one = (name: string, bytes = gif()) => ({ name, data: base64(bytes) })

const word = () => `e-${crypto.randomUUID().slice(0, 8)}`

const add = (who: Person, items: unknown[], env: Env = createTestEnv()) =>
  t.call(who, 'POST', API, { items }, env)

async function added(res: Promise<Response>) {
  const answer = await res
  expect([answer.status, answer.status === 200 ? '' : await answer.clone().text()]).toEqual([
    200,
    '',
  ])
  return addedEmojiSchema.parse(await json(answer)).items
}
const list = async (who: Person) => {
  const res = await t.call(who, 'GET', API)
  expect(res.status).toBe(200)
  return customEmojiListSchema.parse(await json(res))
}
const idOf = async (who: Person, name: string) => {
  const found = (await list(who)).items.find(item => item.name === name)
  if (!found) throw new Error(`no emoji ${name}`)
  return found.id
}
/** One added by this person, in a new or the given environment. */
async function has(who: Person, name = word(), env: Env = createTestEnv()) {
  expect(await added(add(who, [one(name)], env))).toEqual([{ name, refused: null }])
  return { name, id: await idOf(who, name) }
}
const code = async (res: Response | Promise<Response>) => {
  const answer = await res
  const body = await json<{ code?: string; statusCode: number; error: string }>(answer)
  expect(body.statusCode).toBe(answer.status)
  return [answer.status, body.code]
}
const rowsOf = (tenantId: string) =>
  db.select().from(messagingEmoji).where(eq(messagingEmoji.tenantId, tenantId))
const stored = (env: Env) => [...stubs(env).files.objects.keys()]

interface Call {
  url: string
  init?: RequestInit
}
/** Slack: `emoji.list` answers `listing`, and pictures are what `pictures` says, else a 404. */
function slack(listing: unknown, pictures: Record<string, () => Response> = {}): { calls: Call[] } {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input)
    calls.push({ url, init })
    if (url === 'https://slack.com/api/emoji.list') {
      if (listing instanceof Error) throw listing
      return typeof listing === 'string' ? new Response(listing) : Response.json(listing)
    }
    return pictures[url]?.() ?? new Response('no', { status: 404 })
  })
  return { calls }
}
const slackList = (who: Person, env?: Env, token = TOKEN) =>
  t.call(who, 'POST', `${API}/slack/list`, { token }, env)
const slackImport = (who: Person, items: unknown[], env?: Env) =>
  t.call(who, 'POST', `${API}/slack/import`, { items }, env)

describe('adding, listing and removing', () => {
  it('R1 any member adds one, and everyone in the workspace sees it and its picture', async () => {
    const env = createTestEnv()
    const { name, id } = await has(a.ann, word(), env)
    expect(told(env, CUSTOM_EMOJI_ENTITY)).toEqual(['everyone'])
    expect(stored(env)).toEqual([`tenants/${a.tenantId}/messaging/emoji/${id}`])
    const mine = await list(a.ann)
    expect(mine.canAdd).toBe(true)
    expect(mine.items.find(item => item.id === id)).toEqual({
      id,
      name,
      addedBy: { id: a.ann.id, name: a.ann.name },
      canRemove: true,
    })
    const bens = (await list(a.ben)).items.find(item => item.id === id)
    expect(bens?.canRemove).toBe(false)

    const res = await t.call(a.ben, 'GET', `${API}/${id}/picture`, undefined, env)
    expect(res.status).toBe(200)
    expect(Object.fromEntries(res.headers)).toMatchObject({
      'content-type': 'image/gif',
      'content-disposition': 'inline',
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, max-age=31536000, immutable',
    })
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(gif())
  })

  it('R1 a person removes their own, and owners and admins anyone’s, with its bytes', async () => {
    const env = createTestEnv()
    const mine = await has(a.ann, word(), env)
    const theirs = await has(a.ann, word(), env)
    const third = await has(a.ann, word(), env)
    const remove = (who: Person, id: string) =>
      t.call(who, 'DELETE', `${API}/${id}`, undefined, env)
    expect(await code(remove(a.ben, mine.id))).toEqual([403, EMOJI_NOT_YOURS])
    expect((await remove(a.ann, mine.id)).status).toBe(204)
    expect((await remove(a.owner, theirs.id)).status).toBe(204)
    expect((await remove(a.admin, third.id)).status).toBe(204)
    expect(stored(env)).toEqual([])
    expect((await remove(a.ann, mine.id)).status).toBe(404)
    expect((await t.call(a.ann, 'GET', `${API}/${mine.id}/picture`)).status).toBe(404)
  })

  it('R1 a guest sees them and their pictures, adds and removes none, and is told no creator', async () => {
    const env = createTestEnv()
    const { id } = await has(a.ann, word(), env)
    const seen = await list(guest)
    expect(seen.canAdd).toBe(false)
    expect(seen.items.every(item => item.addedBy === null && !item.canRemove)).toBe(true)
    expect((await t.call(guest, 'GET', `${API}/${id}/picture`, undefined, env)).status).toBe(200)
    const { calls } = slack({ ok: true, emoji: {} })
    for (const res of [
      add(guest, [one(word())]),
      t.call(guest, 'DELETE', `${API}/${id}`),
      slackList(guest),
      slackImport(guest, [{ name: word(), url: `${HOST}/a.gif` }]),
    ])
      expect(await code(res)).toEqual([403, EMOJI_MEMBERS_ONLY])
    expect(calls).toEqual([])
  })

  it('R1 a guest who added one while a member no longer may remove it', async () => {
    const who = await t.person(a.tenantId)
    const { id } = await has(who)
    await db
      .update(tenantUsers)
      .set({ role: GUEST_ROLE as 'member' })
      .where(and(eq(tenantUsers.tenantId, a.tenantId), eq(tenantUsers.userId, who.id)))
    expect((await t.call(who, 'DELETE', `${API}/${id}`)).status).toBe(403)
  })

  it('R1 another workspace can neither list, fetch, remove nor react with it', async () => {
    const env = createTestEnv()
    const { name, id } = await has(a.ann, word(), env)
    expect((await list(b.owner)).items.map(item => item.id)).not.toContain(id)
    expect((await t.call(b.owner, 'GET', `${API}/${id}/picture`, undefined, env)).status).toBe(404)
    expect((await t.call(b.owner, 'DELETE', `${API}/${id}`, undefined, env)).status).toBe(404)
    const channel = await t.channel(b.tenantId, 'public', [b.ann])
    const message = await t.send(b.ann, channel)
    expect(
      await code(
        t.call(b.ann, 'PUT', t.url(channel, `messages/${message.id}/reactions`), {
          emoji: `:${name}:`,
          on: true,
        })
      )
    ).toEqual([409, EMOJI_UNKNOWN])
    // The name is free there.
    expect(await added(add(b.ann, [one(name)]))).toEqual([{ name, refused: null }])
    const visitor = await t.person(a.tenantId, null, true)
    expect((await t.call(visitor, 'GET', API)).status).toBeGreaterThanOrEqual(403)
  })

  it('R1 nobody signed out is answered', async () => {
    const res = await t.call({ id: '', name: '', headers: {} }, 'GET', API)
    expect(res.status).toBe(401)
  })
})

describe('adding many at once', () => {
  it('R2 each is added or refused by itself, in the order sent', async () => {
    const taken = await has(a.ann)
    const env = createTestEnv()
    const [first, last] = [word(), word()]
    const items = await added(
      add(
        a.ben,
        [
          one(first),
          one('Bad Name'),
          one('x'),
          one('tada'),
          one(taken.name),
          one('svg-one', new TextEncoder().encode('<svg xmlns="x"></svg>')),
          { name: 'empty-one', data: '' },
          one(first),
          one(last),
        ],
        env
      )
    )
    expect(items.map(item => item.refused)).toEqual([
      null,
      'bad_name',
      'bad_name',
      'standard_name',
      'name_taken',
      'not_a_picture',
      'not_a_picture',
      'name_taken',
      null,
    ])
    expect(stored(env)).toHaveLength(2)
    expect(told(env, CUSTOM_EMOJI_ENTITY)).toEqual(['everyone'])
    expect(stubs(env).hub.broadcasts).toHaveLength(1)
  })

  it('R2 takes 512 KB and no more', async () => {
    const env = createTestEnv()
    const over = await added(add(a.ann, [one(word(), gif(EMOJI_MAX_BYTES + 1))], env))
    expect(over[0]?.refused).toBe('too_large')
    const most = await added(add(a.ann, [one(word(), gif(EMOJI_MAX_BYTES))], env))
    expect(most[0]?.refused).toBeNull()
    expect(stored(env)).toHaveLength(1)
  })

  it('R2 takes PNG, JPEG and WebP too, and tells nobody when nothing was added', async () => {
    const env = createTestEnv()
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    const webp = new TextEncoder().encode('RIFF0000WEBPVP8 ')
    const items = await added(
      add(a.ann, [one(word(), png), one(word(), jpeg), one(word(), webp)], env)
    )
    expect(items.map(item => item.refused)).toEqual([null, null, null])
    const quiet = createTestEnv()
    await added(add(a.ann, [one('tada')], quiet))
    expect(stubs(quiet).hub.broadcasts).toEqual([])
  })

  it('R2 two people adding one name at once get one added, one name_taken, and no stray bytes', async () => {
    const env = createTestEnv()
    const name = word()
    const both = await Promise.all([
      added(add(a.ann, [one(name)], env)),
      added(add(a.ben, [one(name)], env)),
    ])
    expect(both.map(items => items[0]?.refused).sort()).toEqual(['name_taken', null].sort())
    expect(stored(env)).toHaveLength(1)
  })

  it('R2 a full workspace takes no more', async () => {
    const w = await t.workspace()
    await db.insert(messagingEmoji).values(
      Array.from({ length: CUSTOM_EMOJI_MAX - 1 }, (_, i) => ({
        tenantId: w.tenantId,
        name: `n${i}`,
        contentType: 'image/gif',
        sizeBytes: 1,
      }))
    )
    const env = createTestEnv()
    const items = await added(add(w.ann, [one('last-one'), one('one-more')], env))
    expect(items.map(item => item.refused)).toEqual([null, 'workspace_full'])
    expect((await added(add(w.ann, [one('again')], env)))[0]?.refused).toBe('workspace_full')
    expect(stored(env)).toHaveLength(1)
    expect(await rowsOf(w.tenantId)).toHaveLength(CUSTOM_EMOJI_MAX)
  })

  it('R2 refuses too many in one request, and lets fifty batches follow each other', async () => {
    const many = Array.from({ length: 21 }, () => one(word()))
    expect((await add(a.ann, many)).status).toBe(400)
    const env = createTestEnv()
    const who = await t.person(a.tenantId)
    for (let i = 0; i < 50; i++) expect((await add(who, [one('tada')], env)).status).toBe(200)
  }, 60_000)
})

describe('bringing them from Slack', () => {
  it('R3 lists names and addresses, following aliases and leaving out the rest', async () => {
    const { calls } = slack({
      ok: true,
      emoji: {
        'party-parrot': `${HOST}/party.gif`,
        parrot2: 'alias:party-parrot',
        parrot3: 'alias:parrot2',
        yay: 'alias:tada',
        loop: 'alias:loop2',
        loop2: 'alias:loop',
        elsewhere: 'https://example.com/x.gif',
        plain: 'http://emoji.slack-edge.com/T1/x.gif',
      },
    })
    const res = await slackList(a.ann)
    expect(res.status).toBe(200)
    expect(slackEmojiListSchema.parse(await json(res))).toEqual({
      items: ['parrot2', 'parrot3', 'party-parrot'].map(name => ({
        name,
        url: `${HOST}/party.gif`,
      })),
      left: 5,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.init?.method).toBe('POST')
    expect(new Headers(calls[0]?.init?.headers).get('authorization')).toBe(`Bearer ${TOKEN}`)
  })

  it('R3 keeps apart two Slack names that come to one here', async () => {
    slack({ ok: true, emoji: { café: `${HOST}/a.gif`, cafe: `${HOST}/b.gif` } })
    const { items } = slackEmojiListSchema.parse(await json(await slackList(a.ann)))
    expect(items).toEqual([
      { name: 'cafe', url: `${HOST}/a.gif` },
      { name: 'cafe-2', url: `${HOST}/b.gif` },
    ])
  })

  it('R3 says when Slack refuses the token or cannot be reached', async () => {
    slack({ ok: false, error: 'missing_scope' })
    const refused = await slackList(a.ann)
    expect(refused.status).toBe(400)
    expect(await json(refused)).toMatchObject({
      code: SLACK_REFUSED,
      error: expect.stringContaining('emoji:read'),
    })
    for (const listing of [new Error(`failed ${TOKEN}`), '<html>down</html>']) {
      slack(listing)
      expect(await code(slackList(a.ann))).toEqual([502, SLACK_UNREACHABLE])
    }
  })

  it('R3 imports the pictures, and refuses those Slack does not give or that are too big', async () => {
    const big = () =>
      new Response(
        new ReadableStream({
          pull(controller) {
            controller.enqueue(gif(64 * 1024))
          },
        })
      )
    const { calls } = slack(null, {
      [`${HOST}/ok.gif`]: () => new Response(gif()),
      [`${HOST}/big.gif`]: big,
      [`${HOST}/moved.gif`]: () =>
        new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }),
      [`${HOST}/page.gif`]: () => new Response('<html></html>'),
    })
    const env = createTestEnv()
    const names = ['ok', 'big', 'moved', 'page', 'gone'].map(file => ({
      name: `${word()}-${file}`,
      url: `${HOST}/${file}.gif`,
    }))
    const res = await added(
      slackImport(a.ann, [...names, { name: 'tada', url: `${HOST}/never.gif` }], env)
    )
    expect(res.map(item => item.refused)).toEqual([
      null,
      'too_large',
      'not_fetched',
      'not_a_picture',
      'not_fetched',
      'standard_name',
    ])
    expect(stored(env)).toHaveLength(1)
    expect(calls.map(call => call.url).sort()).toEqual(names.map(n => n.url).sort())
    expect(calls.every(call => call.init?.redirect === 'manual')).toBe(true)
  })

  it('R3 fetches nothing that is not on Slack’s emoji hosts', async () => {
    const { calls } = slack(null)
    for (const url of [
      'http://169.254.169.254/latest/meta-data',
      'http://emoji.slack-edge.com/a.gif',
      'https://emoji.slack-edge.com.evil.test/a.gif',
      'https://emoji.slack-edge.com:8443/a.gif',
      'https://user@emoji.slack-edge.com/a.gif',
      'https://localhost/a.gif',
    ])
      expect((await slackImport(a.ann, [{ name: 'mine', url }])).status).toBe(400)
    expect(calls).toEqual([])
  })
})

describe('reacting with one', () => {
  it('R4 reacts with one the workspace has, and takes it back after it is removed', async () => {
    const { name, id } = await has(a.ann)
    const channel = await t.channel(a.tenantId, 'private', [a.ann, a.ben, guest])
    const message = await t.send(a.ann, channel)
    const react = (who: Person, emoji: string, on: boolean) =>
      t.call(who, 'PUT', t.url(channel, `messages/${message.id}/reactions`), { emoji, on })
    const token = `:${name}:`
    const res = await react(guest, token, true)
    expect(res.status).toBe(200)
    expect(messageSchema.parse(await json(res)).reactions).toEqual([
      expect.objectContaining({ emoji: token, count: 1 }),
    ])
    expect(await code(react(a.ann, ':no-such-one:', true))).toEqual([409, EMOJI_UNKNOWN])
    expect((await t.call(a.ann, 'DELETE', `${API}/${id}`)).status).toBe(204)
    expect(await code(react(a.ben, token, true))).toEqual([409, EMOJI_UNKNOWN])
    const back = await react(guest, token, false)
    expect(back.status).toBe(200)
    expect(messageSchema.parse(await json(back)).reactions).toEqual([])
  })
})
