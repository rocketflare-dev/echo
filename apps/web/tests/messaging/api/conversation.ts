/** Workspaces, people, channels and calls, shared by the threads, reactions and mentions tests. */
import {
  createTestEnv,
  createTestSession,
  createTestTenant,
  createTestUser,
  json,
  linkUserToTenant,
  request,
  sessionCookieHeader,
  type setupTestDatabase,
  stubs,
} from '@rocketflare/kit-testkit/integration'
import { type Channel, channelSchema } from '@rocketflare/shared/channels/index'
import {
  type MentionListResponse,
  mentionListResponseSchema,
} from '@rocketflare/shared/mentions/index'
import {
  type MessageChanges,
  type MessagePage,
  messageChangesSchema,
  messagePageSchema,
  type SentMessage,
  sentMessageSchema,
} from '@rocketflare/shared/messages/index'
import { type ThreadPage, threadPageSchema } from '@rocketflare/shared/threads/index'
import { and, eq } from 'drizzle-orm'
import { expect } from 'vitest'
import {
  messagingChannelMembers,
  messagingChannels,
  messagingThreadMembers,
} from '@/messaging/db/schema'

type Db = ReturnType<typeof setupTestDatabase>
type Env = ReturnType<typeof createTestEnv>
type Role = 'owner' | 'admin' | 'member' | 'support'
export interface Person {
  id: string
  name: string | null
  headers: Record<string, string>
}

export function conversation(db: Db) {
  async function person(tenantId: string, role: Role | null = 'member', isGlobalAdmin = false) {
    const user = await createTestUser(db, { isGlobalAdmin })
    if (role) await linkUserToTenant(db, user.id, tenantId, role)
    const headers = sessionCookieHeader(await createTestSession(db, user.id, tenantId))
    return { id: user.id, name: user.name, headers }
  }

  async function workspace() {
    const tenantId = (await createTestTenant(db)).id
    return {
      tenantId,
      owner: await person(tenantId, 'owner'),
      admin: await person(tenantId, 'admin'),
      ann: await person(tenantId),
      ben: await person(tenantId),
      cat: await person(tenantId),
    }
  }

  const join = async (tenantId: string, channelId: string, ...people: Person[]) => {
    await db
      .insert(messagingChannelMembers)
      .values(people.map(p => ({ tenantId, channelId, userId: p.id })))
  }

  async function channel(
    tenantId: string,
    kind: 'public' | 'private' | 'dm',
    members: Person[],
    createdBy?: Person
  ) {
    const [row] = await db
      .insert(messagingChannels)
      .values({
        tenantId,
        kind,
        name: kind === 'dm' ? null : `c-${crypto.randomUUID()}`,
        dmKey: kind === 'dm' ? crypto.randomUUID() : null,
        createdByUserId: createdBy?.id,
      })
      .returning()
    const id = row?.id ?? ''
    if (members.length) await join(tenantId, id, ...members)
    return id
  }

  const leave = (channelId: string, who: Person) =>
    db
      .delete(messagingChannelMembers)
      .where(
        and(
          eq(messagingChannelMembers.channelId, channelId),
          eq(messagingChannelMembers.userId, who.id)
        )
      )

  const url = (channelId: string, rest = 'messages') =>
    `/api/messaging/channels/${channelId}/${rest}`

  const call = (
    who: Person,
    method: string,
    path: string,
    body?: unknown,
    env: Env = createTestEnv()
  ) => request(path, { method, headers: who.headers }, { env, json: body })

  async function parsed<T>(res: Promise<Response>, schema: { parse: (v: unknown) => T }) {
    const answer = await res
    expect(answer.status).toBeLessThan(300)
    return schema.parse(await json(answer))
  }

  const post = (who: Person, channelId: string, body: string, rootId?: string, env?: Env) =>
    call(who, 'POST', url(channelId), { clientId: crypto.randomUUID(), body, rootId }, env)

  const send = (
    who: Person,
    channelId: string,
    body = 'hello',
    rootId?: string,
    env?: Env
  ): Promise<SentMessage> => parsed(post(who, channelId, body, rootId, env), sentMessageSchema)

  const page = (who: Person, channelId: string, query = ''): Promise<MessagePage> =>
    parsed(call(who, 'GET', `${url(channelId)}${query}`), messagePageSchema)
  const changes = (who: Person, channelId: string, since: number): Promise<MessageChanges> =>
    parsed(call(who, 'GET', url(channelId, `changes?since=${since}`)), messageChangesSchema)
  const thread = (
    who: Person,
    channelId: string,
    rootId: string,
    query = ''
  ): Promise<ThreadPage> =>
    parsed(call(who, 'GET', url(channelId, `messages/${rootId}/thread${query}`)), threadPageSchema)
  /** The threads this person is in, by their originals: who sees that one has new replies. */
  const threads = async (who: Person): Promise<string[]> =>
    (
      await db
        .select({ rootId: messagingThreadMembers.rootId })
        .from(messagingThreadMembers)
        .where(eq(messagingThreadMembers.userId, who.id))
    ).map(row => row.rootId)
  const mentions = (who: Person): Promise<MentionListResponse> =>
    parsed(call(who, 'GET', '/api/messaging/mentions'), mentionListResponseSchema)
  const view = (who: Person, channelId: string): Promise<Channel> =>
    parsed(call(who, 'GET', `/api/messaging/channels/${channelId}`), channelSchema)

  return {
    person,
    workspace,
    channel,
    join,
    leave,
    url,
    call,
    post,
    send,
    page,
    changes,
    thread,
    threads,
    mentions,
    view,
  }
}

/** Who was told what: `everyone` for a workspace-wide nudge. */
export function told(env: Env, entity: string): string[] {
  const to = stubs(env).hub.broadcasts.flatMap(call => {
    const event = call.args.at(-1) as { payload: { entity: string } }
    if (event.payload.entity !== entity) return []
    return call.args.length > 2 ? ([call.args[1]].flat() as string[]) : ['everyone']
  })
  return [...new Set(to)].sort()
}

/** Everybody named by any nudge. */
export function toldAnyone(env: Env): string[] {
  return [
    ...new Set(
      stubs(env).hub.broadcasts.flatMap(call =>
        call.args.length > 2 ? ([call.args[1]].flat() as string[]) : ['everyone']
      )
    ),
  ].sort()
}

export const ids = (...people: Person[]) => people.map(p => p.id).sort()
