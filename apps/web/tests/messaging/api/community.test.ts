/**
 * Community channels (`@rocketflare/shared/community`): who reads and writes in one, what holds a guest there,
 * and that nothing learns from it. A test's name starts with the rule it proves. The page they are joined from
 * is `joining-page.test.ts`.
 */

import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  createTestEnv,
  createTestSession,
  createTestUser,
  createUploadRequest,
  directUpload,
  json,
  linkUserToTenant,
  request,
  runQueuedJobs,
  sessionCookieHeader,
  setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { browseChannelsResponseSchema, channelSchema } from '@rocketflare/shared/channels/index'
import {
  COMMUNITY_MAX_PEOPLE,
  communityPeopleSchema,
  communitySettingsSchema,
} from '@rocketflare/shared/community/index'
import { messageFileSchema } from '@rocketflare/shared/files/index'
import { NOTICE_JOB } from '@rocketflare/shared/signals-reading/index'
import { and, eq, ne } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  messagingChannelBars,
  messagingChannelMembers,
  messagingChannels,
  messagingDecisions,
  messagingEarlierAnswers,
  messagingHomeItems,
  messagingMessages,
} from '@/messaging/db/schema'
import { conversation, ids, type Person, told } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { workspace, person, channel, join, url, call, post, send, view, page, thread } =
  conversation(db)
const { startJobs, finishRuns, runsOf } = echoRuns(db)
const API = '/api/messaging'
type Env = ReturnType<typeof createTestEnv>

async function guestOf(tenantId: string): Promise<Person> {
  const user = await createTestUser(db)
  await linkUserToTenant(db, user.id, tenantId, 'guest' as 'member')
  const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
  return { id: user.id, name: user.name, headers }
}

const address = () => `c-${crypto.randomUUID().slice(0, 18)}`

async function answered<T = unknown>(res: Promise<Response>, status = 200): Promise<T> {
  const answer = await res
  expect([answer.status, answer.status === status ? '' : await answer.clone().text()]).toEqual([
    status,
    '',
  ])
  return (status === 204 ? undefined : await json(answer)) as T
}
async function refused(res: Promise<Response>, status: number, code?: string) {
  const answer = await res
  expect(answer.status).toBe(status)
  const body = (await json(answer)) as { statusCode: number; code?: string }
  expect(body.statusCode).toBe(status)
  if (code) expect(body.code).toBe(code)
}

const get = (who: Person, path: string, env?: Env) =>
  call(who, 'GET', `${API}${path}`, undefined, env)
const create = (who: Person, body: Record<string, unknown>, env?: Env) =>
  call(who, 'POST', `${API}/channels`, body, env)
const joinPage = (who: Person, slug: string, env?: Env) =>
  call(who, 'POST', `${API}/community/${slug}/join`, {}, env)
const remove = (who: Person, channelId: string, target: Person, env?: Env) =>
  call(who, 'DELETE', url(channelId, `members/${target.id}`), undefined, env)
const settings = (who: Person, channelId: string, change?: Record<string, unknown>) =>
  call(who, change ? 'PATCH' : 'GET', url(channelId, 'community'), change)
const allow = (who: Person, channelId: string, target: Person, allowed: boolean) =>
  call(who, 'PUT', url(channelId, `community/people/${target.id}/files`), { allowed })
const letBackIn = (who: Person, channelId: string, target: Person) =>
  call(who, 'DELETE', url(channelId, `community/removed/${target.id}`))
const people = async (who: Person, channelId: string) =>
  communityPeopleSchema.parse(await answered(get(who, `/channels/${channelId}/community/people`)))

const mine = async (who: Person) =>
  (await answered<{ items: unknown[] }>(get(who, '/channels'))).items.map(item =>
    channelSchema.parse(item)
  )
const browse = async (who: Person) =>
  browseChannelsResponseSchema.parse(await answered(get(who, '/channels/browse?pageSize=100')))
    .items

const inIt = async (channelId: string) =>
  (
    await db
      .select({ id: messagingChannelMembers.userId })
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, channelId))
  )
    .map(row => row.id)
    .sort()

/** A community channel made by the owner, with Ann and a guest in it; a public one and a private one beside it. */
async function scene() {
  const w = await workspace()
  const slug = address()
  const made = channelSchema.parse(
    await answered(
      create(w.owner, {
        kind: 'public',
        name: `club-${slug}`,
        userIds: [w.ann.id],
        community: { slug, about: 'For everyone' },
      }),
      201
    )
  )
  const room = made.id
  const guest = await guestOf(w.tenantId)
  await answered(joinPage(guest, slug))
  const open = await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann)
  const closed = await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann)
  return { ...w, slug, room, made, guest, open, closed }
}

const note = { bytes: 'plain words', name: 'notes.txt', type: 'text/plain' }
const askUpload = (who: Person, channelId: string, env = createTestEnv()) =>
  createUploadRequest(env, who.headers, 'messaging.file', note as never, {
    channelId,
    name: note.name,
  })
const upload = async (who: Person, channelId: string, env = createTestEnv()) => {
  const res = await directUpload(env, who.headers, 'messaging.file', note as never, {
    channelId,
    name: note.name,
  })
  expect(res.status).toBe(201)
  return messageFileSchema.parse(await json(res))
}
const sendFiles = (who: Person, channelId: string, fileIds: string[]) =>
  call(who, 'POST', url(channelId), { clientId: crypto.randomUUID(), body: 'see', fileIds })

describe('making one and finding it', () => {
  it('R9 looks like a public channel to members and to the guest in it', async () => {
    const w = await scene()
    expect(w.made).toMatchObject({ kind: 'public', community: true, canRemoveGuests: true })
    const listed = (await browse(w.ben)).find(one => one.id === w.room)
    expect(listed).toMatchObject({ community: true, isMember: false })
    expect(await view(w.ben, w.room)).toMatchObject({ kind: 'public', community: true })
    expect(await view(w.guest, w.room)).toMatchObject({ kind: 'public', mayUpload: false })
    expect((await view(w.guest, w.room)).canRemoveGuests).toBeUndefined()
    const [row] = await db.select().from(messagingChannels).where(eq(messagingChannels.id, w.room))
    expect(row?.kind).toBe('private')
  })

  it('R3 a new guest is welcomed there once, by Echo, and a reply to it asks Echo nothing', async () => {
    const w = await scene()
    const welcomes = async (reader: Person) =>
      (await page(reader, w.room)).items.filter(m => m.echo && m.body.includes(w.guest.id))
    const [hello, ...more] = await welcomes(w.ann)
    expect(more).toEqual([])
    expect(hello).toMatchObject({ author: null, rootId: null, echo: { state: 'answered' } })
    expect(hello?.mentions).toEqual([expect.objectContaining({ id: w.guest.id })])
    // Unread to those in it, and a mention to nobody.
    expect(await view(w.ann, w.room)).toMatchObject({ unread: true, unreadMentions: 0 })
    expect((await view(w.guest, w.room)).unreadMentions).toBe(0)

    await answered(post(w.ann, w.room, 'Hello, and welcome', hello?.id), 201)
    const replies = (await thread(w.ann, w.room, hello?.id as string)).items
    expect(replies.filter(m => m.rootId && m.echo)).toEqual([])

    await answered(call(w.guest, 'POST', url(w.room, 'leave')), 204)
    await answered(joinPage(w.guest, w.slug))
    expect(await welcomes(w.ann)).toHaveLength(1)
    // A colleague joins as in any public channel.
    const before = (await page(w.ann, w.room)).items.length
    await answered(call(w.ben, 'POST', url(w.room, 'join')))
    expect((await page(w.ann, w.room)).items).toHaveLength(before)
  })

  it('R6 says who is of the workspace and who a guest, on what they wrote after they have gone too', async () => {
    const w = await scene()
    await send(w.ann, w.room, 'from us')
    await send(w.guest, w.room, 'from outside')
    const written = async (reader: Person) =>
      new Map((await page(reader, w.room)).items.map(m => [m.body, m.authorIs]))
    for (const reader of [w.ann, w.ben, w.guest]) {
      expect(await written(reader)).toEqual(
        expect.objectContaining(
          new Map([
            ['from us', 'team'],
            ['from outside', 'guest'],
          ])
        )
      )
      const { teamIds, guestIds } = await view(reader, w.room)
      expect(teamIds).toContain(w.ann.id)
      expect(teamIds).not.toContain(w.guest.id)
      expect(guestIds).toContain(w.guest.id)
    }
    await answered(call(w.ann, 'DELETE', url(w.room, `members/${w.guest.id}`)), 204)
    expect((await written(w.ann)).get('from outside')).toBe('guest')
    expect((await view(w.ann, w.room)).teamIds).not.toContain(w.guest.id)
    // Of a colleague it is said in community channels alone.
    const room = await channel(w.tenantId, 'private', [w.ann], w.ann)
    await send(w.ann, room, 'just us')
    expect((await page(w.ann, room)).items[0]?.authorIs).toBeUndefined()
    expect((await view(w.ann, room)).teamIds).toBeUndefined()
  })

  it('R9 a member reads, searches and opens its files without joining, and joins to write', async () => {
    const w = await scene()
    await send(w.ann, w.room, 'the quokka has landed')
    const env = createTestEnv()
    const file = await upload(w.ann, w.room, env)
    await answered(sendFiles(w.ann, w.room, [file.id]), 201)

    const said = (await page(w.ben, w.room)).items.filter(m => !m.echo)
    expect(said.length).toBe(2)
    const opened = await request(`/api/files/${file.id}`, { headers: w.ben.headers }, { env })
    expect(opened.status).toBe(200)
    await opened.arrayBuffer()
    const found = await answered(call(w.ben, 'GET', '/api/search?q=quokka'))
    expect(JSON.stringify(found)).toContain('quokka has landed')
    await refused(post(w.ben, w.room, 'hello'), 403, 'not_in_channel')

    await answered(call(w.ben, 'POST', url(w.room, 'join')))
    await send(w.ben, w.room, 'hello')
  })

  it('R9 lists the workspace’s own channels before community ones, across pages', async () => {
    const w = await workspace()
    for (const name of ['aaa', 'ccc'])
      await answered(create(w.owner, { kind: 'public', name, community: { slug: address() } }), 201)
    for (const name of ['bbb', 'zzz'])
      await answered(create(w.owner, { kind: 'public', name }), 201)
    const names = async (number: number) =>
      browseChannelsResponseSchema
        .parse(await answered(get(w.ben, `/channels/browse?pageSize=3&page=${number}`)))
        .items.map(one => [one.name, one.community ?? false])
    expect(await names(1)).toEqual([
      ['bbb', false],
      ['zzz', false],
      ['aaa', true],
    ])
    expect(await names(2)).toEqual([['ccc', true]])
  })

  it('R9 only owners and admins make one, change its page or close it', async () => {
    const w = await scene()
    const community = { slug: address() }
    await refused(
      create(w.ann, { kind: 'public', name: address(), community }),
      403,
      'community_owners_and_admins'
    )
    await refused(settings(w.ann, w.room, { open: false }), 403, 'community_owners_and_admins')
    await refused(settings(w.guest, w.room), 403)
    const seen = communitySettingsSchema.parse(await answered(settings(w.ann, w.room)))
    expect(seen).toMatchObject({ slug: w.slug, open: true, canEdit: false, people: 3 })
    expect(seen.pageUrl.endsWith(`/community/${w.slug}`)).toBe(true)
    const changed = communitySettingsSchema.parse(
      await answered(settings(w.admin, w.room, { about: 'New words' }))
    )
    expect(changed.about).toBe('New words')
  })

  it('R9 an address is taken once across workspaces, and a name once beside public channels', async () => {
    const w = await scene()
    const other = await workspace()
    await refused(
      create(other.owner, { kind: 'public', name: address(), community: { slug: w.slug } }),
      409,
      'community_address_taken'
    )
    await refused(
      create(w.owner, { kind: 'public', name: w.made.name, community: { slug: address() } }),
      409,
      'channel_name_taken'
    )
    await refused(create(w.ben, { kind: 'public', name: w.made.name }), 409, 'channel_name_taken')
  })

  it('R9 another workspace finds, reads, joins and changes nothing of it', async () => {
    const w = await scene()
    await send(w.ann, w.room, 'the quokka has landed')
    const other = await workspace()
    const stranger = await guestOf(other.tenantId)
    for (const who of [other.owner, stranger]) {
      await refused(get(who, `/channels/${w.room}`), 404)
      await refused(call(who, 'GET', url(w.room)), 404)
      await refused(joinPage(who, w.slug), 404)
    }
    await refused(settings(other.owner, w.room), 404)
    await refused(settings(other.owner, w.room, { open: false }), 404)
    await refused(remove(other.owner, w.room, w.guest), 404)
    await refused(allow(other.owner, w.room, w.guest, true), 404)
    await refused(letBackIn(other.owner, w.room, w.guest), 404)
    expect(await browse(other.owner)).toEqual([])
    const found = await answered(call(other.owner, 'GET', '/api/search?q=quokka'))
    expect(JSON.stringify(found)).not.toContain('landed')
    expect((await request(url(w.room, 'community'))).status).toBe(401)
  })
})

describe('what a guest reaches', () => {
  it('R2 that channel and nothing else, until they join another from its page', async () => {
    const w = await scene()
    await send(w.ben, w.open, 'colleagues only quokka')
    expect((await mine(w.guest)).map(c => c.id)).toEqual([w.room])
    await refused(get(w.guest, `/channels/${w.open}`), 404)
    await refused(get(w.guest, `/channels/${w.closed}`), 404)
    await refused(call(w.guest, 'POST', url(w.open, 'join')), 403)
    await refused(get(w.guest, '/channels/browse'), 403)
    // Search is closed to guests altogether.
    await refused(call(w.guest, 'GET', '/api/search?q=quokka'), 403, 'role_confined')

    const second = address()
    const other = channelSchema.parse(
      await answered(
        create(w.owner, { kind: 'public', name: address(), community: { slug: second } }),
        201
      )
    )
    await refused(get(w.guest, `/channels/${other.id}`), 404)
    await answered(joinPage(w.guest, second))
    expect((await mine(w.guest)).map(c => c.id).sort()).toEqual([w.room, other.id].sort())
  })

  it('R2 cannot write directly to anyone they share only community channels with', async () => {
    const w = await scene()
    await refused(
      call(w.guest, 'POST', `${API}/direct-messages`, { userIds: [w.ann.id] }),
      403,
      'guest_not_shared'
    )
  })

  it('R2 is not added or invited to one as a guest, nor made with it', async () => {
    const w = await scene()
    const other = await guestOf(w.tenantId)
    await refused(
      call(w.ann, 'POST', url(w.room, 'members'), { userIds: [other.id] }),
      409,
      'community_has_a_page'
    )
    await refused(
      call(w.ann, 'POST', url(w.room, 'guests'), { email: 'x@example.test' }),
      409,
      'community_has_a_page'
    )
    await refused(
      create(w.owner, {
        kind: 'public',
        name: address(),
        userIds: [other.id],
        community: { slug: address() },
      }),
      409,
      'community_has_a_page'
    )
  })

  it('R2 is held to a number of messages a minute, and a member is not', async () => {
    const w = await scene()
    const env = createTestEnv()
    const answers: number[] = []
    for (let i = 0; i < 25; i++)
      answers.push((await post(w.guest, w.room, `n${i}`, undefined, env)).status)
    expect(answers).toContain(429)
    expect(answers.filter(status => status === 201).length).toBeGreaterThanOrEqual(20)
    await send(w.ann, w.room, 'still here', undefined, env)
  })
})

describe('Echo', () => {
  it('R3 a guest’s @echo is only words, and @channel is refused them', async () => {
    const w = await scene()
    const env = createTestEnv()
    await send(w.guest, w.room, '<@echo> hello?', undefined, env)
    await startJobs(env)
    expect(await runsOf(w.tenantId)).toEqual([])
    await refused(call(w.guest, 'POST', `${API}/direct-messages/echo`), 403)
    await refused(post(w.guest, w.room, '<@channel> hi'), 403)
    await send(w.ann, w.room, '<@channel> hi')
  })

  it('R3 asked there by a member, Echo has that conversation alone, with no guest in it too', async () => {
    const w = await scene()
    await db.delete(messagingChannelMembers).where(eq(messagingChannelMembers.userId, w.guest.id))
    const env = createTestEnv()
    await send(w.ann, w.open, 'zeppelin ELSEWHERE', undefined, env)
    await send(w.ann, w.room, 'zeppelin HERE', undefined, env)
    await send(w.ann, w.room, '<@echo> zeppelin?', undefined, env)
    await startJobs(env)
    const calls = await finishRuns(env, w.tenantId, [
      { toolCalls: [{ name: 'search_messages', input: { query: 'zeppelin' } }] },
      submit(),
    ])
    const sent = JSON.stringify(calls.map(one => one.messages))
    expect(sent).toContain('zeppelin HERE')
    expect(sent).not.toContain('ELSEWHERE')
    const offered = JSON.stringify(calls[0]?.tools)
    expect(offered).toContain('search_messages')
    expect(offered).not.toMatch(/web_search|search_knowledge|get_document|lookup_facts|remember/)
  })
})

describe('removing a guest', () => {
  it('R4 any member, admin or owner in it removes one, for good', async () => {
    const w = await scene()
    for (const by of [w.ann, w.owner]) {
      const guest = await guestOf(w.tenantId)
      await answered(joinPage(guest, w.slug))
      await answered(remove(by, w.room, guest), 204)
      await refused(get(guest, `/channels/${w.room}`), 404)
      await refused(joinPage(guest, w.slug), 403, 'community_removed')
      expect((await people(w.ann, w.room)).removed.map(one => one.userId)).toContain(guest.id)
    }
    await answered(call(w.admin, 'POST', url(w.room, 'join')))
    await answered(remove(w.admin, w.room, w.guest), 204)
  })

  it('R4 one not in it, or a guest, removes nobody, and nobody removes a colleague', async () => {
    const w = await scene()
    await refused(remove(w.ben, w.room, w.guest), 403, 'cannot_remove_members')
    const other = await guestOf(w.tenantId)
    await answered(joinPage(other, w.slug))
    await refused(remove(other, w.room, w.guest), 403, 'guests_cannot')
    await refused(remove(w.owner, w.room, w.ann), 403, 'cannot_remove_members')
    expect(await inIt(w.room)).toEqual(ids(w.owner, w.ann, w.guest, other))
  })

  it('R4 a guest in it is refused every one of its settings routes, with a body that passes', async () => {
    const w = await scene()
    const other = await guestOf(w.tenantId)
    await answered(joinPage(other, w.slug))
    await answered(remove(w.ann, w.room, other), 204)
    await refused(settings(w.guest, w.room), 403)
    await refused(settings(w.guest, w.room, { open: false }), 403)
    await refused(get(w.guest, `/channels/${w.room}/community/people`), 403)
    await refused(allow(w.guest, w.room, w.guest, true), 403)
    await refused(letBackIn(w.guest, w.room, other), 403)
    expect((await people(w.ann, w.room)).removed.map(one => one.userId)).toEqual([other.id])
  })

  it('R4 one who left by themselves may come back, and one let back in may join again', async () => {
    const w = await scene()
    await answered(call(w.guest, 'POST', url(w.room, 'leave')), 204)
    await answered(joinPage(w.guest, w.slug))
    await answered(remove(w.ann, w.room, w.guest), 204)
    await refused(letBackIn(w.ben, w.room, w.guest), 403)
    await answered(letBackIn(w.ann, w.room, w.guest), 204)
    expect(await inIt(w.room)).not.toContain(w.guest.id)
    await answered(joinPage(w.guest, w.slug))
    expect(await inIt(w.room)).toContain(w.guest.id)
  })

  it('R4 one removed while sending leaves nothing sent after the removal', async () => {
    const w = await scene()
    const [sent, removed] = await Promise.all([
      post(w.guest, w.room, 'racing'),
      remove(w.ann, w.room, w.guest),
    ])
    expect(removed.status).toBe(204)
    expect([201, 404]).toContain(sent.status)
    await refused(post(w.guest, w.room, 'after'), 404)
    const said = await db
      .select()
      .from(messagingMessages)
      .where(eq(messagingMessages.channelId, w.room))
    expect(said.filter(m => !m.echoState).map(m => m.body)).toEqual(
      sent.status === 201 ? ['racing'] : []
    )
  })
})

describe('files', () => {
  it('R5 a guest sends none until a member in it allows it, and none once stopped', async () => {
    const w = await scene()
    expect((await askUpload(w.guest, w.room)).status).toBe(403)
    await refused(allow(w.ben, w.room, w.guest, true), 403)
    await refused(allow(w.guest, w.room, w.guest, true), 403)
    await answered(allow(w.ann, w.room, w.guest, true), 204)
    expect((await people(w.ann, w.room)).filesAllowed).toEqual([w.guest.id])
    expect((await view(w.guest, w.room)).mayUpload).toBeUndefined()

    const env = createTestEnv()
    const first = await upload(w.guest, w.room, env)
    await answered(sendFiles(w.guest, w.room, [first.id]), 201)
    const held = await upload(w.guest, w.room, env)
    await answered(allow(w.ann, w.room, w.guest, false), 204)
    await refused(sendFiles(w.guest, w.room, [held.id]), 403, 'community_files_not_allowed')
    expect((await askUpload(w.guest, w.room)).status).toBe(403)
  })

  it('R5 removal forgets the permission, and becoming a member ends the limit', async () => {
    const w = await scene()
    await answered(allow(w.ann, w.room, w.guest, true), 204)
    await answered(remove(w.ann, w.room, w.guest), 204)
    await answered(letBackIn(w.ann, w.room, w.guest), 204)
    await answered(joinPage(w.guest, w.slug))
    expect((await askUpload(w.guest, w.room)).status).toBe(403)
    const newcomer = await person(w.tenantId)
    await answered(call(newcomer, 'POST', url(w.room, 'join')))
    await upload(newcomer, w.room)
  })
})

describe('closed and full', () => {
  it('R9 closed to new people, while those in it stay and colleagues still join', async () => {
    const w = await scene()
    await answered(settings(w.owner, w.room, { open: false }))
    const late = await guestOf(w.tenantId)
    await refused(joinPage(late, w.slug), 409, 'community_closed')
    await answered(joinPage(w.guest, w.slug))
    await send(w.guest, w.room, 'still in')
    await answered(call(w.ben, 'POST', url(w.room, 'join')))
  })

  it('R9 takes no more than its limit, two at once included', async () => {
    const w = await scene()
    const already = (await inIt(w.room)).length
    const filler = await Promise.all(
      Array.from({ length: COMMUNITY_MAX_PEOPLE - already - 1 }, () => guestOf(w.tenantId))
    )
    await join(w.tenantId, w.room, ...filler)
    const [one, two] = [await guestOf(w.tenantId), await guestOf(w.tenantId)]
    const answers = await Promise.all([joinPage(one, w.slug), joinPage(two, w.slug)])
    expect(answers.map(res => res.status).sort()).toEqual([200, 409])
    expect(await inIt(w.room)).toHaveLength(COMMUNITY_MAX_PEOPLE)
    await refused(call(w.ben, 'POST', url(w.room, 'join')), 409, 'community_full')
  }, 60_000)
})

describe('what is told and what is learned', () => {
  it('R9 a change is told to its people and members, never to a guest outside it', async () => {
    const w = await scene()
    const outside = await guestOf(w.tenantId)
    const env = createTestEnv()
    await send(w.ann, w.room, 'news', undefined, env)
    const named = stubs(env)
      .hub.broadcasts.filter(one => one.args.length > 2)
      .flatMap(one => [one.args[1]].flat())
    expect(named).not.toContain(outside.id)
    expect(told(env, 'messaging:channels')).not.toContain(outside.id)
  })

  it('R2 nothing said there reaches facts, earlier answers, decisions or Home', async () => {
    const w = await scene()
    const env = createTestEnv()
    await send(w.ann, w.room, 'Where is the quokka, and who decided?', undefined, env)
    await send(w.guest, w.room, 'We decided to ship on Friday. Ann, can you do it?', undefined, env)
    const queued = stubs(env).queue.messages.map(({ body }) => (body as { type: string }).type)
    expect(queued.filter(type => /fact|earlier|decision/.test(type))).toEqual([])
    await runQueuedJobs(env, db, NOTICE_JOB)
    for (const table of [messagingDecisions, messagingHomeItems, messagingEarlierAnswers])
      expect(await db.select().from(table).where(eq(table.tenantId, w.tenantId))).toEqual([])
    expect(
      await db
        .select()
        .from(messagingChannelBars)
        .where(eq(messagingChannelBars.tenantId, w.tenantId))
    ).toEqual([])
  })
})

describe('what a community guest is told about people', () => {
  const profile = (who: Person, of: Person) =>
    answered<Record<string, unknown>>(get(who, `/people/${of.id}`))
  const active = (who: Person, env?: Env) =>
    call(who, 'POST', `${API}/presence/active`, undefined, env)
  const present = async (who: Person) =>
    (await answered<{ items: { userId: string }[] }>(get(who, '/presence'))).items.map(
      one => one.userId
    )
  const toldPresence = (env: Env) => told(env, 'messaging:presence')

  it('R11 name and picture: no address, no role, no presence or status', async () => {
    const w = await scene()
    await answered(call(w.owner, 'PUT', `${API}/presence/status`, { status: { text: 'away' } }))
    expect(await profile(w.guest, w.owner)).toEqual({
      id: w.owner.id,
      name: w.owner.name,
      email: '',
      avatarUrl: null,
      role: 'member',
    })
    const env = createTestEnv()
    await answered(active(w.ann, env), 204)
    expect(toldPresence(env)).not.toContain(w.guest.id)
    expect(toldPresence(env)).toContain(w.ben.id)
    expect(await present(w.guest)).toEqual([])
    expect(await present(w.ben)).toContain(w.ann.id)
    expect((await profile(w.ben, w.owner)).role).toBe('owner')

    // Nor of another guest, nor they of this one.
    const other = await guestOf(w.tenantId)
    await answered(joinPage(other, w.slug))
    const theirs = createTestEnv()
    await answered(active(other, theirs), 204)
    expect(toldPresence(theirs)).not.toContain(w.guest.id)
    expect(await present(w.guest)).not.toContain(other.id)
    expect((await profile(w.guest, other)).role).toBe('guest')
  })

  it('R11 one who also shares a private channel with them keeps what guests have', async () => {
    const w = await scene()
    await db
      .update(messagingChannelMembers)
      .set({ lastReadSeq: 0 })
      .where(eq(messagingChannelMembers.userId, w.guest.id))
    await join(w.tenantId, w.closed, w.guest)
    const env = createTestEnv()
    await answered(active(w.ann, env), 204)
    expect(toldPresence(env)).toContain(w.guest.id)
    expect(await present(w.guest)).toContain(w.ann.id)
    await answered(active(w.owner), 204)
    expect(await present(w.guest)).not.toContain(w.owner.id)
  })

  it('R11 no route a guest may call gives them anybody’s address, with or without a name', async () => {
    const w = await scene()
    // Nameless: whatever falls back to an address would show it.
    for (const one of [w.ann, w.owner])
      await db.update(users).set({ name: '' }).where(eq(users.id, one.id))
    const said = await send(w.ann, w.room, `<@${w.guest.id}> <@channel> quokka`)
    await send(w.owner, w.room, `<@${w.ann.id}> here`, said.id)
    const env = createTestEnv()
    const file = await upload(w.ann, w.room, env)
    await answered(sendFiles(w.ann, w.room, [file.id]), 201)
    await answered(
      call(w.ann, 'PUT', url(w.room, `messages/${said.id}/reactions`), { emoji: '👍', on: true })
    )
    await answered(call(w.guest, 'PUT', `${API}/blocks/${w.owner.id}`), 204)

    const paths = [
      '/channels',
      `/channels/${w.room}`,
      `/channels/${w.room}/members`,
      `/channels/${w.room}/messages`,
      `/channels/${w.room}/messages/${said.id}/thread`,
      `/channels/${w.room}/changes?since=0`,
      '/mentions',
      '/people',
      `/people?q=${encodeURIComponent('example')}`,
      `/people/${w.ann.id}`,
      `/people/${w.owner.id}`,
      '/presence',
      '/blocks',
      `/community/${w.slug}`,
      `/notifications/recent?channels=${w.room}`,
      '/notifications/settings',
      '/echo-always',
    ]
    const answers = await Promise.all(
      paths.map(async path => [path, await (await get(w.guest, path)).text()] as const)
    )
    answers.push([
      'report',
      await (
        await call(w.guest, 'POST', `${API}/reports`, {
          kind: 'message',
          channelId: w.room,
          messageId: said.id,
          reason: 'harassment',
        })
      ).text(),
    ])
    for (const path of ['/api/search?q=quokka', '/api/me', '/api/notifications'])
      answers.push([path, await (await call(w.guest, 'GET', path)).text()])
    const others = await db
      .select({ email: users.email })
      .from(users)
      .innerJoin(tenantUsers, eq(tenantUsers.userId, users.id))
      .where(and(eq(tenantUsers.tenantId, w.tenantId), ne(users.id, w.guest.id)))
    // They are answers with something in them, not refusals.
    expect(Object.fromEntries(answers)[`/channels/${w.room}/messages`]).toContain('quokka')
    for (const [path, body] of answers)
      for (const { email } of others) expect([path, body.includes(email)]).toEqual([path, false])
  })
})
