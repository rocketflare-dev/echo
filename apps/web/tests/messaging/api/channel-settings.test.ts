/**
 * A channel's settings over the real app (`@rocketflare/shared/channel-settings`): who may change what, starting
 * channels and newcomers, what Echo is told, and the picture's bytes.
 */
import { files } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  directUpload,
  json,
  request,
  runQueuedJobs,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import {
  type ChannelSettings,
  channelPictureSchema,
  channelSettingsSchema,
  ECHO_CONTEXT_MAX,
} from '@rocketflare/shared/channel-settings/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { DELETE_FILES_JOB } from '@rocketflare/shared/messaging/index'
import { and, eq } from 'drizzle-orm'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { messagingChannels, messagingMessages } from '@/messaging/db/schema'
import { conversation, ids, type Person, told } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, person, channel, send, call, view, leave } = conversation(db)
const { answer } = echoRuns(db)

let w: Awaited<ReturnType<typeof workspace>>
let other: Awaited<ReturnType<typeof workspace>>
beforeAll(async () => {
  other = await workspace()
})
beforeEach(async () => {
  w = await workspace()
})

const at = (id: string, rest = '') => `/api/messaging/channels/${id}${rest}`
const change = (who: Person, id: string, input: object, env = createTestEnv()) =>
  call(who, 'PATCH', at(id), input, env)
const result = async (res: Response) => [res.status, (await json<{ code?: string }>(res)).code]
const settings = async (who: Person, id: string): Promise<ChannelSettings> =>
  channelSettingsSchema.parse(await json(await call(who, 'GET', at(id, '/settings'))))
const mine = async (who: Person) =>
  (await json<{ items: Channel[] }>(await call(who, 'GET', '/api/messaging/channels'))).items
const named = () => `n-${crypto.randomUUID()}`

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const png = { bytes: PNG, name: 'logo.png', type: 'image/png' }
const upload = (who: Person, channelId: string, file: object = png, env = createTestEnv()) =>
  directUpload(env, who.headers, 'messaging.channel-picture', file as typeof png, { channelId })

describe('R2: who changes a channel’s name and Echo’s text', () => {
  it('R2: a public channel’s creator, and owners and admins who have not joined it', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    for (const who of [w.ann, w.owner, w.admin]) {
      const name = named()
      const res = await change(who, id, { name, echoContext: `by ${who.id}` })
      expect(res.status).toBe(200)
      expect(await settings(w.ben, id)).toMatchObject({ name, echoContext: `by ${who.id}` })
      expect((await view(w.ben, id)).name).toBe(name)
    }
    expect(await result(await change(w.ben, id, { name: named() }))).toEqual([
      403,
      'cannot_edit_channel',
    ])
    expect(await settings(w.ben, id)).toMatchObject({ canEdit: false, canSetStarting: false })
    expect(await settings(w.admin, id)).toMatchObject({ canEdit: true, canSetStarting: true })
  })

  it('R2: a private channel’s is whoever may remove people, and a 404 to an owner outside it', async () => {
    const id = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    expect((await change(w.ann, id, { echoContext: 'SECRET' })).status).toBe(200)
    expect((await change(w.ben, id, { echoContext: 'x' })).status).toBe(403)
    for (const who of [w.owner, w.admin, w.cat, other.owner]) {
      for (const res of [
        await call(who, 'GET', at(id, '/settings')),
        await change(who, id, { name: named() }),
        await call(who, 'GET', at(id, '/picture')),
        await call(who, 'DELETE', at(id, '/picture')),
      ])
        expect(res.status).toBe(404)
    }
    // The creator gone, it passes to whoever has been there longest.
    await leave(id, w.ann)
    expect((await change(w.ben, id, { echoContext: 'now mine' })).status).toBe(200)
  })

  it('R3: an owner inside a private channel changes its picture, and nothing else; an admin not even that', async () => {
    const id = await channel(w.tenantId, 'private', [w.ann, w.owner, w.admin], w.ann)
    expect(await settings(w.owner, id)).toMatchObject({
      canEdit: false,
      canChangePicture: true,
      canSetStarting: false,
    })
    expect((await change(w.owner, id, { name: named() })).status).toBe(403)
    expect((await upload(w.owner, id)).status).toBe(201)
    expect((await settings(w.ann, id)).pictureUrl).not.toBeNull()
    expect((await settings(w.admin, id)).canChangePicture).toBe(false)
    expect((await upload(w.admin, id)).status).toBe(403)
    expect((await call(w.admin, 'DELETE', at(id, '/picture'))).status).toBe(403)
    expect((await call(w.owner, 'DELETE', at(id, '/picture'))).status).toBe(204)
    // Taken out of it, they have no more say than anyone outside.
    await leave(id, w.owner)
    expect((await upload(w.owner, id)).status).toBe(404)
  })

  it('refuses a direct message, another workspace, a visiting platform admin and no session', async () => {
    const dm = await channel(w.tenantId, 'dm', [w.ann, w.ben], w.ann)
    expect(await result(await call(w.ann, 'GET', at(dm, '/settings')))).toEqual([
      403,
      'direct_message_fixed',
    ])
    expect((await change(w.ann, dm, { echoContext: 'x' })).status).toBe(403)
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const visitor = await person(w.tenantId, 'support', true)
    for (const who of [other.owner, visitor]) {
      expect((await call(who, 'GET', at(id, '/settings'))).status).toBeGreaterThanOrEqual(403)
      expect((await change(who, id, { name: named() })).status).toBeGreaterThanOrEqual(403)
    }
    expect((await request(at(id, '/settings'))).status).toBe(401)
    expect((await request(at(id), { method: 'PATCH' }, { json: { name: 'x' } })).status).toBe(401)
  })

  it('refuses a taken public name, no change at all, and a text too long', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const taken = (await view(w.ann, await channel(w.tenantId, 'public', [w.ann], w.ann))).name
    expect(await result(await change(w.ann, id, { name: taken }))).toEqual([
      409,
      'channel_name_taken',
    ])
    expect((await change(w.ann, id, {})).status).toBe(400)
    const long = 'x'.repeat(ECHO_CONTEXT_MAX + 1)
    expect((await change(w.ann, id, { echoContext: long })).status).toBe(400)
    // A private channel may have the name of any other, and says nothing of it.
    const hidden = await channel(w.tenantId, 'private', [w.ann], w.ann)
    expect((await change(w.ann, hidden, { name: taken })).status).toBe(200)
  })

  it('a new name reaches open tabs and the index; another change tells nobody', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    const root = await send(w.ann, id)
    // This one alone: the other test files share the database.
    await db
      .update(messagingMessages)
      .set({ indexDueRev: null })
      .where(eq(messagingMessages.id, root.id))
    const due = async () =>
      (
        await db
          .select({ due: messagingMessages.indexDueRev })
          .from(messagingMessages)
          .where(eq(messagingMessages.id, root.id))
      )[0]?.due
    const quiet = createTestEnv()
    await change(w.ann, id, { echoContext: 'words' }, quiet)
    expect(told(quiet, 'messaging:channels')).toEqual([])
    expect(await due()).toBeNull()
    const loud = createTestEnv()
    await change(w.ann, id, { name: named() }, loud)
    expect(told(loud, 'messaging:channels')).toEqual([...ids(w.ann, w.ben), 'everyone'].sort())
    expect(await due()).toBeGreaterThan(0)
  })

  it('a private channel’s new name is told to its people alone', async () => {
    const id = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const env = createTestEnv()
    await change(w.ann, id, { name: named() }, env)
    expect(told(env, 'messaging:channels')).toEqual(ids(w.ann, w.ben))
  })
})

describe('R2: what Echo is told', () => {
  it('R2: Echo has the text where it was written, and nowhere else', async () => {
    const env = createTestEnv()
    const here = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    const there = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    await change(w.ann, here, { echoContext: 'Orders starting ZX are WHOLESALE' })
    const asked = async (id: string) => {
      await send(w.ben, id, '<@echo> what is ZX12?', undefined, env)
      return JSON.stringify((await answer(env, w.tenantId, [submit()]))[0]?.messages)
    }
    expect(await asked(here)).toContain('WHOLESALE')
    expect(await asked(there)).not.toContain('WHOLESALE')
  })
})

describe('R1: starting channels', () => {
  it('R1: owners and admins choose them, among public channels only', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    expect(await result(await change(w.ann, id, { isStarting: true }))).toEqual([
      403,
      'cannot_set_starting',
    ])
    for (const who of [w.owner, w.admin]) {
      expect((await change(who, id, { isStarting: false })).status).toBe(200)
      expect((await change(who, id, { isStarting: true })).status).toBe(200)
    }
    expect((await settings(w.ann, id)).isStarting).toBe(true)
    const hidden = await channel(w.tenantId, 'private', [w.owner], w.owner)
    expect(await result(await change(w.owner, hidden, { isStarting: true }))).toEqual([
      409,
      'starting_needs_public',
    ])
  })

  it('R1: a newcomer is put in every one, with nothing unread, once', async () => {
    const [one, two, plain] = [
      await channel(w.tenantId, 'public', [w.ann], w.ann),
      await channel(w.tenantId, 'public', [w.ann], w.ann),
      await channel(w.tenantId, 'public', [w.ann], w.ann),
    ]
    await send(w.ann, one, 'said before they came')
    for (const id of [one, two]) await change(w.owner, id, { isStarting: true })
    const dee = await person(w.tenantId)
    const first = await mine(dee)
    expect(first.map(c => c.id).sort()).toEqual([one, two].sort())
    expect(first.map(c => c.unread)).toEqual([false, false])
    // Leaving is final, and a channel made a starting one later is not theirs.
    expect((await call(dee, 'POST', at(one, '/leave'))).status).toBe(204)
    await change(w.owner, plain, { isStarting: true })
    expect((await mine(dee)).map(c => c.id)).toEqual([two])
  })

  it('R1: whoever has used the workspace already is not moved', async () => {
    expect(await mine(w.cat)).toEqual([])
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await change(w.owner, id, { isStarting: true })
    expect(await mine(w.cat)).toEqual([])
  })

  it('R1: two first requests at once place them once', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await change(w.owner, id, { isStarting: true })
    const dee = await person(w.tenantId)
    await Promise.all([mine(dee), mine(dee), mine(dee)])
    expect((await mine(dee)).map(c => c.id)).toEqual([id])
  })

  it('R1: a visiting platform admin and another workspace’s newcomer are put in none', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    await change(w.owner, id, { isStarting: true })
    const visitor = await person(w.tenantId, 'support', true)
    expect((await call(visitor, 'GET', '/api/messaging/channels')).status).toBe(403)
    expect(await mine(await person(other.tenantId))).toEqual([])
  })
})

describe('R3: a channel’s picture', () => {
  const shown = async (who: Person, url: string, env: ReturnType<typeof createTestEnv>) => {
    const res = await call(who, 'GET', url, undefined, env)
    return { res, bytes: new Uint8Array(await res.arrayBuffer()) }
  }

  it('R3: is shown wherever the channel is, to whoever may read it', async () => {
    const env = createTestEnv()
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    expect(await view(w.ben, id)).not.toHaveProperty('pictureUrl')
    const res = await upload(w.ann, id, png, env)
    expect(res.status).toBe(201)
    const { pictureUrl } = channelPictureSchema.parse(await json(res))
    expect((await view(w.ben, id)).pictureUrl).toBe(pictureUrl)
    expect((await settings(w.ben, id)).pictureUrl).toBe(pictureUrl)
    const browse = await json<{ items: { id: string; pictureUrl?: string }[] }>(
      await call(w.cat, 'GET', '/api/messaging/channels/browse')
    )
    expect(browse.items.find(c => c.id === id)?.pictureUrl).toBe(pictureUrl)
    const { res: read, bytes } = await shown(w.cat, pictureUrl, env)
    expect([read.status, read.headers.get('Content-Type'), bytes]).toEqual([200, 'image/png', PNG])
    expect((await shown(other.owner, pictureUrl, env)).res.status).toBe(404)
    // The kit's own file route opens it for nobody, its uploader included.
    const fileId = new URL(pictureUrl, 'http://x').searchParams.get('v')
    expect((await call(w.ann, 'GET', `/api/files/${fileId}`, undefined, env)).status).toBe(404)
  })

  it('R3: a private channel’s is a 404 outside it, and to someone taken out', async () => {
    const env = createTestEnv()
    const id = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
    const { pictureUrl } = channelPictureSchema.parse(await json(await upload(w.ann, id, png, env)))
    expect((await shown(w.ben, pictureUrl, env)).res.status).toBe(200)
    expect((await shown(w.owner, pictureUrl, env)).res.status).toBe(404)
    await leave(id, w.ben)
    expect((await shown(w.ben, pictureUrl, env)).res.status).toBe(404)
  })

  it('R3: a file that is not the picture it says is refused, and so is who may not change it', async () => {
    const id = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
    for (const file of [
      { bytes: '<svg onload="x"/>', name: 'a.png', type: 'image/png' },
      { bytes: '<svg/>', name: 'a.svg', type: 'image/svg+xml' },
    ])
      expect(await result(await upload(w.ann, id, file))).toEqual([400, 'not_a_picture'])
    expect(await view(w.ann, id)).not.toHaveProperty('pictureUrl')
    expect((await upload(w.ben, id)).status).toBe(403)
    expect((await upload(other.ann, id)).status).toBe(404)
    expect((await call(w.ben, 'DELETE', at(id, '/picture'))).status).toBe(403)
  })

  it('R3: replacing or removing it deletes the old one, its row and its bytes', async () => {
    const env = createTestEnv()
    const id = await channel(w.tenantId, 'public', [w.ann], w.ann)
    const kept = async () => {
      const rows = await db
        .select({ key: files.key })
        .from(files)
        .where(and(eq(files.tenantId, w.tenantId), eq(files.scope, 'messaging.channel-picture')))
      return rows.map(row => row.key)
    }
    await upload(w.ann, id, png, env)
    const [old] = await kept()
    await upload(w.ann, id, png, env)
    const [now, ...more] = await kept()
    expect(more).toEqual([])
    expect(now).not.toBe(old)
    expect((await call(w.ann, 'DELETE', at(id, '/picture'), undefined, env)).status).toBe(204)
    expect(await kept()).toEqual([])
    await runQueuedJobs(env, db, DELETE_FILES_JOB)
    for (const key of [old, now]) expect(stubs(env).files.objects.has(key ?? '')).toBe(false)
    expect((await call(w.ann, 'GET', at(id, '/picture'), undefined, env)).status).toBe(404)
    const [row] = await db.select().from(messagingChannels).where(eq(messagingChannels.id, id))
    expect(row?.pictureFileId).toBeNull()
  })
})
