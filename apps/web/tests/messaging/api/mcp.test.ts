/**
 * Echo from other apps (docs/app/mcp.md): messaging's tools over the real `/mcp`, as a connected app calls
 * them. A test's name starts with the rule it proves.
 */

import { allTables } from '@rocketflare/kit-sdk/db'
import {
  callMcpTool,
  connectMcp,
  createTestEnv,
  enableMcp,
  json,
  mcpClient,
  mcpTestEnv,
  setupTestDatabase,
  stubs,
  toolJson,
} from '@rocketflare/kit-testkit/integration'
import { channelSchema } from '@rocketflare/shared/channels/index'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { and, eq } from 'drizzle-orm'
import { describe, expect, it } from 'vitest'
import {
  messagingApps,
  messagingBlocks,
  messagingChannelMembers,
  messagingChannels,
  messagingMentions,
  messagingMessages,
} from '@/messaging/db/schema'
import { conversation, type Person } from './conversation'
import { echoRuns, submit } from './echo-runs'

const db = setupTestDatabase()
const { person, workspace, channel, send, page, call, thread } = conversation(db)
const { runsOf, finishRuns } = echoRuns(db)
type Options = Omit<Parameters<typeof callMcpTool>[2], 'as' | 'tenant' | 'args'>

const WRITES = ['messaging_create_channel', 'messaging_post', 'messaging_ask_echo']

const use = (
  tenantId: string,
  who: Person,
  tool: string,
  args: Record<string, unknown> = {},
  options: Options = {}
) => callMcpTool(db, tool, { as: who.id, tenant: tenantId, args, ...options })

/** What the tool answered, which must not be a refusal. */
async function got<T>(...call: Parameters<typeof use>): Promise<T> {
  const res = await use(...call)
  expect([res.listed, res.isError, res.isError ? res.text : '']).toEqual([true, false, ''])
  return res.json as T
}
async function refused(...call: Parameters<typeof use>): Promise<string> {
  const res = await use(...call)
  expect([res.listed, res.isError]).toEqual([true, true])
  return res.text ?? ''
}

interface Listed {
  conversations: { id: string; kind: string; name: string; unread: boolean }[]
  notJoined: { id: string; name: string }[]
}
interface Read {
  messages: { id: string; seq: number; from: string; text: string }[]
  hasOlder: boolean
}
interface Asked {
  questionId: string
  threadId: string
  url: string
}

async function world() {
  const w = await workspace()
  return {
    ...w,
    open: await channel(w.tenantId, 'public', [w.ann, w.ben], w.ann),
    elsewhere: await channel(w.tenantId, 'public', [w.ben], w.ben),
    secret: await channel(w.tenantId, 'private', [w.ann, w.ben], w.ann),
    dm: await channel(w.tenantId, 'dm', [w.ann, w.ben], w.ann),
  }
}

const offered = use

const messagesIn = (channelId: string) =>
  db.select().from(messagingMessages).where(eq(messagingMessages.channelId, channelId))

describe('R1: what a connected app does for its person', () => {
  it('R1: lists what they are in and the public channels they could join', async () => {
    const w = await world()
    await send(w.ben, w.secret, 'unread')
    const { conversations, notJoined } = await got<Listed>(
      w.tenantId,
      w.ann,
      'messaging_list_channels'
    )
    expect(conversations.map(c => c.id).sort()).toEqual([w.open, w.secret, w.dm].sort())
    expect(conversations.find(c => c.id === w.secret)?.unread).toBe(true)
    expect(conversations.find(c => c.id === w.dm)?.name).toBe(w.ben.name)
    expect(notJoined.map(c => c.id)).toEqual([w.elsewhere])

    const one = conversations.find(c => c.id === w.open)?.name ?? ''
    const found = await got<Listed>(w.tenantId, w.ann, 'messaging_list_channels', { q: one })
    expect(found.conversations.map(c => c.id)).toEqual([w.open])
  })

  it('R1: reads a channel a page at a time, and a thread, with names for mentions', async () => {
    const w = await world()
    const first = await send(w.ben, w.open, `*Hello* <@${w.ann.id}>`)
    await send(w.ann, w.open, 'second')
    await send(w.ann, w.open, 'third')
    await send(w.ann, w.open, 'a reply', first.id)

    const newest = await got<Read>(w.tenantId, w.ann, 'messaging_read', {
      channelId: w.open,
      limit: 2,
    })
    expect(newest.messages.map(m => m.text)).toEqual(['second', 'third'])
    expect(newest.hasOlder).toBe(true)
    const older = await got<Read>(w.tenantId, w.ann, 'messaging_read', {
      channelId: w.open,
      before: newest.messages[0]?.seq,
    })
    expect(older).toMatchObject({
      messages: [{ id: first.id, from: w.ben.name, text: `Hello @${w.ann.name}`, replies: 1 }],
      hasOlder: false,
    })
    const inThread = await got(w.tenantId, w.ann, 'messaging_read', {
      channelId: w.open,
      threadId: first.id,
    })
    expect(inThread).toMatchObject({ original: { id: first.id }, replies: [{ text: 'a reply' }] })
  })

  it('R1: a page of very long messages is cut to what fits, and says there is more', async () => {
    const w = await world()
    for (let i = 0; i < 7; i++) await send(w.ben, w.open, `${i}`.padEnd(8000, 'x'))
    const read = await got<Read>(w.tenantId, w.ann, 'messaging_read', { channelId: w.open })
    expect(read.hasOlder).toBe(true)
    expect(read.messages.length).toBeGreaterThan(1)
    expect(read.messages.length).toBeLessThan(7)
    expect(read.messages.at(-1)?.text[0]).toBe('6')
  })

  it('R1: creates a channel with only them in it, and says why it could not', async () => {
    const w = await world()
    const made = await got<{ id: string; name: string; url: string }>(
      w.tenantId,
      w.ann,
      'messaging_create_channel',
      { name: 'Launch Plans', kind: 'private' }
    )
    expect(made.name).toBe('launch-plans')
    expect(made.url).toContain(encodeURIComponent(`/channels/${made.id}`))
    const people = await db
      .select({ userId: messagingChannelMembers.userId })
      .from(messagingChannelMembers)
      .where(eq(messagingChannelMembers.channelId, made.id))
    expect(people).toEqual([{ userId: w.ann.id }])

    const named = { name: 'news', kind: 'public' }
    await got(w.tenantId, w.ann, 'messaging_create_channel', named)
    expect(await refused(w.tenantId, w.ben, 'messaging_create_channel', named)).toContain(
      'already exists'
    )
    expect(
      await refused(w.tenantId, w.ann, 'messaging_create_channel', { name: 'a/b', kind: 'public' })
    ).toContain('Use letters')
  })

  it('R1: posts and replies as them, telling the open tabs', async () => {
    const w = await world()
    const env = createTestEnv()
    const { id } = await got<{ id: string }>(
      w.tenantId,
      w.ann,
      'messaging_post',
      { channelId: w.secret, text: 'From another app' },
      { env }
    )
    expect((await page(w.ben, w.secret)).items).toMatchObject([
      { id, body: 'From another app', author: { id: w.ann.id } },
    ])
    expect(stubs(env).hub.broadcasts.length).toBeGreaterThan(0)
    await got(w.tenantId, w.ann, 'messaging_post', {
      channelId: w.secret,
      threadId: id,
      text: 'And a reply',
    })
    expect((await thread(w.ben, w.secret, id)).items.map(m => m.body)).toEqual(['And a reply'])
  })

  it('R1: asks Echo, hears that it is working, and gets the answer', async () => {
    const w = await world()
    const env = createTestEnv()
    const asked = await got<Asked>(
      w.tenantId,
      w.ann,
      'messaging_ask_echo',
      { question: 'When does it fly?' },
      { env }
    )
    const look = (waitSeconds = 0) =>
      got(w.tenantId, w.ann, 'messaging_echo_answer', { questionId: asked.questionId, waitSeconds })
    expect(await look()).toMatchObject({ state: 'working' })
    // No address in it counts as one the person wrote, so no tool of the run may open it unasked.
    expect(await runsOf(w.tenantId)).toMatchObject([
      { status: 'queued', requestedByUserId: w.ann.id, inputFromRequester: false },
    ])
    await finishRuns(env, w.tenantId, [submit()])
    expect(await look(4)).toMatchObject({ state: 'answered', text: 'It flies on Friday.' })

    const again = await got<Asked>(
      w.tenantId,
      w.ann,
      'messaging_ask_echo',
      { question: 'And back?', threadId: asked.threadId },
      { env }
    )
    expect(again.threadId).toBe(asked.threadId)
    expect(again.questionId).not.toBe(asked.questionId)
  })

  it('R1: says so when Echo waits for its person, and never shows more than the question', async () => {
    const w = await world()
    const asked = await got<Asked>(w.tenantId, w.ann, 'messaging_ask_echo', { question: 'Send it' })
    await db
      .update(messagingMessages)
      .set({ echoState: 'asking' })
      .where(eq(messagingMessages.echoQuestionId, asked.questionId))
    const res = await got<{ url: string }>(w.tenantId, w.ann, 'messaging_echo_answer', {
      questionId: asked.questionId,
    })
    expect(res).toMatchObject({ state: 'needs_approval' })
    expect(res.url).toContain('/open/')
  })

  it('R1: asks nothing while Ask Echo is off', async () => {
    const w = await world()
    await db
      .insert(allTables(db).domainSettings)
      .values({ tenantId: w.tenantId, domain: 'ask-echo', enabled: false })
    await refused(w.tenantId, w.ann, 'messaging_ask_echo', { question: 'Anyone there?' })
    expect(await runsOf(w.tenantId)).toEqual([])
  })
})

describe('R2: a connection that may only read', () => {
  it('R2: is offered nothing that writes, and lists for someone new without placing them', async () => {
    const w = await world()
    await db
      .update(messagingChannels)
      .set({ isStarting: true })
      .where(eq(messagingChannels.id, w.open))
    const only = { exposure: 'read_only' } as const
    for (const tool of WRITES)
      expect([tool, (await use(w.tenantId, w.ann, tool, {}, only)).listed]).toEqual([tool, false])
    // Cat has never opened the app, so listing on the page would put them in `open`.
    const { conversations, notJoined } = await got<Listed>(
      w.tenantId,
      w.cat,
      'messaging_list_channels',
      {},
      only
    )
    expect(conversations).toEqual([])
    expect(notJoined.map(c => c.id).sort()).toEqual([w.open, w.elsewhere].sort())
    await got(w.tenantId, w.ann, 'messaging_read', { channelId: w.secret }, only)
  })

  it('R2: with the read scope alone, every write is refused and nothing is written', async () => {
    const w = await world()
    const scopes = { scopes: ['mcp:read'] } as Options
    const args = {
      messaging_create_channel: { name: 'nope', kind: 'public' },
      messaging_post: { channelId: w.open, text: 'nope' },
      messaging_ask_echo: { question: 'nope' },
    }
    for (const [tool, input] of Object.entries(args))
      await expect(use(w.tenantId, w.ann, tool, input, scopes)).rejects.toThrow()
    expect(await messagesIn(w.open)).toEqual([])
    expect(
      await db
        .select()
        .from(messagingChannels)
        .where(and(eq(messagingChannels.tenantId, w.tenantId), eq(messagingChannels.name, 'nope')))
    ).toEqual([])
  })
})

describe('R3: only what they can open in Echo', () => {
  it('R3: nobody outside a private channel or direct message finds, reads or posts there', async () => {
    const w = await world()
    await send(w.ann, w.secret, 'SECRETFACT')
    await send(w.ann, w.dm, 'SECRETFACT')
    // Rights open nothing: an owner is as anyone else.
    for (const who of [w.cat, w.owner]) {
      const listed = JSON.stringify(await got(w.tenantId, who, 'messaging_list_channels'))
      for (const channelId of [w.secret, w.dm]) {
        expect(listed).not.toContain(channelId)
        expect(await refused(w.tenantId, who, 'messaging_read', { channelId })).toContain(
          'Channel not found'
        )
        await refused(w.tenantId, who, 'messaging_post', { channelId, text: 'hi' })
      }
    }
    expect(await messagesIn(w.secret)).toHaveLength(1)
  })

  it('R3: a member of another workspace is offered the tools and sees none of this one', async () => {
    const w = await world()
    await send(w.ann, w.open, 'SECRETFACT')
    const other = await workspace()
    expect(await got(other.tenantId, other.ann, 'messaging_list_channels')).toEqual({
      conversations: [],
      notJoined: [],
    })
    await refused(other.tenantId, other.ann, 'messaging_read', { channelId: w.open })
    await refused(other.tenantId, other.ann, 'messaging_post', { channelId: w.open, text: 'hi' })
  })

  it('R3: an answer is its asker’s alone, and so is the conversation it stands in', async () => {
    const w = await world()
    const { questionId } = await got<Asked>(w.tenantId, w.ann, 'messaging_ask_echo', {
      question: 'Mine alone',
    })
    // Ben has a conversation with Echo of their own, so only whose question it is can refuse.
    await got(w.tenantId, w.ben, 'messaging_ask_echo', { question: 'Theirs' })
    for (const who of [w.ben, w.cat])
      await refused(w.tenantId, who, 'messaging_echo_answer', { questionId })
  })

  it('R3: a blocked person’s words, a private answer and a deleted message are withheld', async () => {
    const w = await world()
    await send(w.ben, w.open, 'BLOCKEDWORDS')
    const gone = await send(w.ann, w.open, 'DELETEDWORDS')
    await call(w.ann, 'DELETE', `/api/messaging/channels/${w.open}/messages/${gone.id}`)
    const question = await send(w.owner, await joined(w.owner, w.open, w.tenantId), 'asking')
    await db.insert(messagingMessages).values({
      tenantId: w.tenantId,
      channelId: w.open,
      clientId: crypto.randomUUID(),
      seq: 90,
      rev: 90,
      body: 'PRIVATEWORDS',
      echoState: 'answered',
      echoQuestionId: question.id,
      privateToUserId: w.owner.id,
    })
    await db
      .insert(messagingBlocks)
      .values({ tenantId: w.tenantId, userId: w.ann.id, blockedUserId: w.ben.id })
    const read = JSON.stringify(
      await got(w.tenantId, w.ann, 'messaging_read', { channelId: w.open })
    )
    for (const word of ['BLOCKEDWORDS', 'DELETEDWORDS', 'PRIVATEWORDS'])
      expect(read).not.toContain(word)
    expect(read).toContain('someone you have blocked')
  })

  it('R3: a public channel is read before joining, and posted to only after', async () => {
    const w = await world()
    await send(w.ben, w.elsewhere, 'open to all')
    const read = await got<Read>(w.tenantId, w.ann, 'messaging_read', { channelId: w.elsewhere })
    expect(read.messages.map(m => m.text)).toEqual(['open to all'])
    expect(
      await refused(w.tenantId, w.ann, 'messaging_post', { channelId: w.elsewhere, text: 'hi' })
    ).toContain('Join this channel first')
  })
})

describe('R4: where a guest reads', () => {
  it('R4: a post is refused, and reading says there is one', async () => {
    const w = await world()
    const guest = await person(w.tenantId, GUEST_ROLE as 'member')
    const room = await channel(w.tenantId, 'private', [w.ann, w.ben, guest], w.ann)
    expect(
      await refused(w.tenantId, w.ann, 'messaging_post', { channelId: room, text: 'internal' })
    ).toContain('guest')
    expect(await messagesIn(room)).toEqual([])
    const { conversations } = await got<Listed>(w.tenantId, w.ann, 'messaging_list_channels')
    expect(conversations.find(c => c.id === room)).toMatchObject({ includesGuests: true })
    // The page is unchanged: the person themselves may write there.
    await send(w.ann, room, 'in person')
  })

  it('R4: a guest connects no app', async () => {
    const w = await world()
    const guest = await person(w.tenantId, GUEST_ROLE as 'member')
    await channel(w.tenantId, 'private', [w.ann, guest], w.ann)
    await expect(use(w.tenantId, guest, 'messaging_list_channels')).rejects.toThrow()
  })
})

/** A connection of an app registered under `name`, and a way to call its tools. */
async function connected(tenantId: string, who: Person, name: string | null) {
  const env = mcpTestEnv()
  const clientId = `https://${crypto.randomUUID()}.example.com/client.json`
  if (name !== null)
    await db
      .insert(allTables(db).oauthClients)
      .values({ clientId, clientName: name, redirectUris: [], fetchedAt: new Date() })
  await enableMcp(db, tenantId, who.id, { exposure: 'all' })
  const { accessToken, path } = await connectMcp(db, env, {
    tenantId,
    userId: who.id,
    clientId,
    scopes: ['mcp:read', 'mcp:write'],
  })
  return async <T = { id: string }>(tool: string, args: Record<string, unknown>) => {
    const client = await mcpClient(env, accessToken, { path })
    try {
      const result = await client.callTool({ name: tool, arguments: args })
      const isError = result.isError === true
      return { isError, json: (isError ? null : toolJson(result)) as T, raw: result }
    } finally {
      await client.close()
    }
  }
}

const card = {
  title: 'Deploy <@channel>',
  url: 'https://example.com/deploys/42',
  status: { label: 'Done', tone: 'good' },
  fields: [{ name: 'Service', value: 'web' }],
  actions: [{ label: 'Open', url: 'https://example.com/open' }],
}

const mentionsIn = (messageId: string) =>
  db.select().from(messagingMentions).where(eq(messagingMentions.messageId, messageId))

describe('R7: a post says which connected app made it', () => {
  it('R7: keeps the name the connection was registered with, on posts, replies and questions', async () => {
    const w = await world()
    const use = await connected(w.tenantId, w.ann, 'Claude')
    const first = await use('messaging_post', {
      channelId: w.open,
      text: 'hello',
      via: 'Somebody else',
      appName: 'Somebody else',
    })
    await use('messaging_post', { channelId: w.open, threadId: first.json.id, text: 'a reply' })
    await use('messaging_ask_echo', { question: 'When?' })
    expect((await page(w.ben, w.open)).items).toMatchObject([{ via: 'Claude' }])
    expect((await thread(w.ben, w.open, first.json.id)).items).toMatchObject([{ via: 'Claude' }])
    const asked = await db
      .select({ via: messagingMessages.viaApp })
      .from(messagingMessages)
      .where(and(eq(messagingMessages.tenantId, w.tenantId), eq(messagingMessages.body, 'When?')))
    expect(asked).toEqual([{ via: 'Claude' }])

    const read = await use<Read>('messaging_read', { channelId: w.open })
    expect(read.json.messages).toMatchObject([{ from: w.ann.name, via: 'Claude' }])
  })

  it('R7: a name that is not one short line of ordinary characters is not used', async () => {
    const w = await world()
    for (const name of [null, 'x'.repeat(200), 'Claude\u202e', 'Echo', '   ']) {
      const use = await connected(w.tenantId, w.ann, name)
      await use('messaging_post', { channelId: w.open, text: 'hello' })
    }
    const lines = await connected(w.tenantId, w.ann, 'Claude\nCode')
    await lines('messaging_post', { channelId: w.open, text: 'hello' })
    expect((await page(w.ann, w.open)).items.map(message => message.via)).toEqual([
      ...Array(5).fill('a connected app'),
      'Claude Code',
    ])
  })

  it('R7: a message from the page has none, and the page cannot set one or a card', async () => {
    const w = await world()
    await call(w.ann, 'POST', `/api/messaging/channels/${w.open}/messages`, {
      clientId: crypto.randomUUID(),
      body: 'typed here',
      via: 'Claude',
      viaApp: 'Claude',
      card: { title: 'Mine', fields: [], actions: [] },
    })
    const [message] = (await page(w.ben, w.open)).items
    expect(message?.body).toBe('typed here')
    expect(message).not.toHaveProperty('via')
    expect(message).not.toHaveProperty('card')
  })
})

describe('a card from a connected app', () => {
  it('is drawn for readers, with the same words as its body', async () => {
    const w = await world()
    const use = await connected(w.tenantId, w.ann, 'Claude')
    const { json: posted } = await use('messaging_post', {
      channelId: w.open,
      text: 'Look',
      card,
    })
    const [message] = (await page(w.ben, w.open)).items
    expect(message).toMatchObject({
      id: posted.id,
      author: { id: w.ann.id },
      via: 'Claude',
      card: { above: 'Look', title: 'Deploy @channel', url: card.url, fields: card.fields },
    })
    for (const words of ['Look', 'Deploy @channel', 'Done', 'Service: web', 'Open'])
      expect(message?.body).toContain(words)
    const read = await use<Read>('messaging_read', { channelId: w.open })
    expect(read.json.messages[0]?.text).toContain('Service: web')

    // Its words would no longer be the card's.
    const edited = await call(
      w.ann,
      'PATCH',
      `/api/messaging/channels/${w.open}/messages/${posted.id}`,
      { body: 'changed' }
    )
    expect(edited.status).toBe(409)
  })

  it('needs no text, takes only https links, and needs one of the two', async () => {
    const w = await world()
    const use = await connected(w.tenantId, w.ann, 'Claude')
    expect((await use('messaging_post', { channelId: w.open, card })).isError).toBe(false)
    for (const args of [{}, { card: { ...card, url: 'http://example.com' } }, { card: {} }])
      expect((await use('messaging_post', { channelId: w.open, ...args })).isError).toBe(true)
    expect(await messagesIn(w.open)).toHaveLength(1)
  })

  it('mentions nobody except in its text, as the text of a message would', async () => {
    const w = await world()
    const use = await connected(w.tenantId, w.ann, 'Claude')
    const ben = `<@${w.ben.id}>`
    const quiet = await use('messaging_post', {
      channelId: w.open,
      card: {
        title: `For ${ben} <<@channel>>`,
        status: { label: ben },
        fields: [{ name: ben, value: '<@channel>', url: 'https://example.com/<@channel>' }],
        actions: [{ label: ben, url: 'https://example.com' }],
      },
    })
    expect(await mentionsIn(quiet.json.id)).toEqual([])
    const named = await use('messaging_post', { channelId: w.open, card: { text: `For ${ben}` } })
    expect(await mentionsIn(named.json.id)).toMatchObject([{ userId: w.ben.id }])
  })

  it('changes none of the rules of a post', async () => {
    const w = await world()
    const guest = await person(w.tenantId, GUEST_ROLE as 'member')
    const room = await channel(w.tenantId, 'private', [w.ann, guest], w.ann)
    const use = await connected(w.tenantId, w.ann, 'Claude')
    for (const args of [
      { channelId: room, card },
      { channelId: w.elsewhere, card },
      { channelId: w.open, card: { text: '<@echo> when?' } },
    ])
      expect((await use('messaging_post', args)).isError).toBe(true)
    expect(await messagesIn(room)).toEqual([])
    expect(await messagesIn(w.open)).toEqual([])
    expect(await runsOf(w.tenantId)).toEqual([])
    // An admin who has not allowed the tool: it is not there.
    const only = { exposure: 'read_only' } as const
    const args = { channelId: w.open, card }
    expect((await offered(w.tenantId, w.ann, 'messaging_post', args, only)).listed).toBe(false)
  })
})

describe('a post with a key', () => {
  it('is made once however often it is sent, and is not changed', async () => {
    const w = await world()
    const use = await connected(w.tenantId, w.ann, 'Claude')
    const post = (args: Record<string, unknown>) =>
      use('messaging_post', { channelId: w.open, key: 'deploy-42', ...args })
    const first = await post({ text: 'one' })
    const again = await post({ text: 'two', card })
    expect(again.json).toEqual(first.json)
    expect((await page(w.ann, w.open)).items).toMatchObject([{ body: 'one' }])

    const reply = { threadId: first.json.id, key: 'reply', text: 'r' }
    await post(reply)
    await post(reply)
    expect((await page(w.ann, w.open)).items[0]?.thread?.replyCount).toBe(1)
  })

  it('is its own for each channel, person and connection', async () => {
    const w = await world()
    const mine = await connected(w.tenantId, w.ann, 'Claude')
    const other = await connected(w.tenantId, w.ann, 'Claude')
    const theirs = await connected(w.tenantId, w.ben, 'Claude')
    const args = { channelId: w.open, key: 'k', text: 'hi' }
    const ids = [
      await mine('messaging_post', args),
      await mine('messaging_post', { ...args, channelId: w.secret }),
      await other('messaging_post', args),
      await theirs('messaging_post', args),
    ].map(result => result.json.id)
    expect(new Set(ids).size).toBe(4)
  })
})

describe('a message an app wrote', () => {
  it('is read as the app’s, and marked as one', async () => {
    const w = await world()
    const [app] = await db
      .insert(messagingApps)
      .values({ tenantId: w.tenantId, name: 'Deploys', keyHash: crypto.randomUUID(), keyHint: 'x' })
      .returning()
    await db.insert(messagingMessages).values({
      tenantId: w.tenantId,
      channelId: w.open,
      clientId: crypto.randomUUID(),
      appId: app?.id,
      seq: 90,
      rev: 90,
      body: 'Deployed',
    })
    const read = await got<Read>(w.tenantId, w.ann, 'messaging_read', { channelId: w.open })
    expect(read.messages).toMatchObject([{ from: 'Deploys', app: true, text: 'Deployed' }])
  })
})

describe('a post asks Echo nothing', () => {
  it('neither by its mention, nor as a follow-up in a thread, nor in the conversation with Echo', async () => {
    const w = await world()
    const env = createTestEnv()
    const question = await send(w.ann, w.open, '<@echo> when?', undefined, env)
    await finishRuns(env, w.tenantId, [submit()])
    const before = (await runsOf(w.tenantId)).length
    expect(before).toBe(1)
    expect(
      await refused(w.tenantId, w.ann, 'messaging_post', { channelId: w.open, text: '<@echo> hi' })
    ).toContain('messaging_ask_echo')
    // In the app, this reply would ask it again.
    await got(w.tenantId, w.ann, 'messaging_post', {
      channelId: w.open,
      threadId: question.id,
      text: 'thanks',
    })
    const mine = channelSchema.parse(
      await json(await call(w.ann, 'POST', '/api/messaging/direct-messages/echo'))
    )
    await refused(w.tenantId, w.ann, 'messaging_post', { channelId: mine.id, text: 'hi' })
    expect(await runsOf(w.tenantId)).toHaveLength(before)
  })
})

/** Puts them in, and answers the channel. */
async function joined(who: Person, channelId: string, tenantId: string) {
  await db.insert(messagingChannelMembers).values({ tenantId, channelId, userId: who.id })
  return channelId
}
