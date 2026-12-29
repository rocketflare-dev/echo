/**
 * What being a guest changes (`@rocketflare/shared/guests`), for the services that read and write
 * conversations. It imports none of them, so any of them may import it.
 */
import { rows } from '@rocketflare/kit-sdk/db'
import type { PersonCtx, RequestCtx } from '@rocketflare/kit-sdk/http'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import {
  GUEST_NOT_SHARED,
  GUEST_ROLE,
  GUESTS_CANNOT,
  isGuestRole,
} from '@rocketflare/shared/guests/index'
import {
  type AnyColumn,
  and,
  asc,
  eq,
  exists,
  inArray,
  ne,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import { messagingChannelMembers, messagingChannels } from '../../db/schema'

type Reading = Pick<RequestCtx, 'db' | 'tenantId'>
/** Whose eyes a condition is asked for: a request's, or a search's or a job's. */
type Reader = Pick<RequestCtx, 'db' | 'tenantId' | 'userId'>

/** For a query with the reader's `tenant_users` row in its `from`: a guest opens no public channel by its being public. */
export const readsPublicChannels = ne(tenantUsers.role, GUEST_ROLE)

/** The caller, by the membership this request was let in with. */
export const isGuest = (ctx: Pick<RequestCtx, 'role'>): boolean => isGuestRole(ctx.role)

const asReader = alias(tenantUsers, 'reader')

/** The reader is a guest here, as the database has it now: for a condition, which a job may ask too. */
const readerIsGuest = ({ db, tenantId, userId }: Reader) =>
  exists(
    db
      .select({ one: sql`1` })
      .from(asReader)
      .where(
        and(
          eq(asReader.tenantId, tenantId),
          eq(asReader.userId, userId),
          eq(asReader.role, GUEST_ROLE)
        )
      )
  )

/** For a query with `messaging_channels` in its `from`, beside the membership: no public channel is a guest's. */
export const readsChannel = (ctx: Reader) =>
  or(ne(messagingChannels.kind, 'public'), not(readerIsGuest(ctx)))

/**
 * Whether the reader may know of this person. A guest knows only themselves and whoever is in a
 * conversation with them now; anyone else is as a stranger to them.
 */
export function knownTo(ctx: Reader, person: AnyColumn | SQL) {
  const mine = alias(messagingChannelMembers, 'mine')
  const theirs = alias(messagingChannelMembers, 'theirs')
  return or(
    not(readerIsGuest(ctx)),
    sql`${person} = ${ctx.userId}`,
    exists(
      ctx.db
        .select({ one: sql`1` })
        .from(mine)
        .innerJoin(
          theirs,
          and(eq(theirs.tenantId, mine.tenantId), eq(theirs.channelId, mine.channelId))
        )
        .where(
          and(
            eq(mine.tenantId, ctx.tenantId),
            eq(mine.userId, ctx.userId),
            eq(theirs.userId, person)
          )
        )
    )
  )
}

/**
 * `knownTo` from the other side, for whom to tell: with a `tenant_users` row in the query's `from`, whether
 * that person may know of this one.
 */
export function mayKnowOf({ db, tenantId }: Reading, userId: string) {
  const mine = alias(messagingChannelMembers, 'mine')
  const theirs = alias(messagingChannelMembers, 'theirs')
  return or(
    ne(tenantUsers.role, GUEST_ROLE),
    eq(tenantUsers.userId, userId),
    exists(
      db
        .select({ one: sql`1` })
        .from(mine)
        .innerJoin(
          theirs,
          and(eq(theirs.tenantId, mine.tenantId), eq(theirs.channelId, mine.channelId))
        )
        .where(
          and(
            eq(mine.tenantId, tenantId),
            eq(mine.userId, userId),
            eq(theirs.userId, tenantUsers.userId)
          )
        )
    )
  )
}

/** A person's address as this reader gets it: a guest is given nobody's. */
export const emailSeenBy = (ctx: Reader) =>
  sql<string>`case when ${readerIsGuest(ctx)} then '' else ${users.email} end`

/**
 * 403 where a guest among these people shares no private channel with one of the others, who is still in
 * the workspace. One query, and only direct messages ask it.
 */
export async function refuseUnsharedGuest(
  db: Reading['db'],
  ctx: PersonCtx,
  userIds: string[],
  unless?: () => Promise<void>
): Promise<void> {
  const people = sql.join(
    userIds.map(id => sql`${id}::uuid`),
    sql`, `
  )
  const found = rows(
    await db.execute(sql`
      select 1 from tenant_users g
      join tenant_users o on o.tenant_id = g.tenant_id and o.user_id <> g.user_id
        and o.user_id in (${people})
      where g.tenant_id = ${ctx.tenantId}::uuid and g.role = ${GUEST_ROLE}
        and g.user_id in (${people})
        and not exists (
          select 1 from messaging_channel_members a
          join messaging_channel_members b on b.tenant_id = a.tenant_id and b.channel_id = a.channel_id
          join messaging_channels c on c.tenant_id = a.tenant_id and c.id = a.channel_id
          where a.tenant_id = g.tenant_id and a.user_id = g.user_id and b.user_id = o.user_id
            and c.kind = 'private'
        )
      limit 1`)
  )
  if (!found.length) return
  await unless?.()
  ctx.forbidden(
    'A guest can write only to people who share a private channel with them',
    GUEST_NOT_SHARED
  )
}

export function refuseGuest(ctx: PersonCtx, words: string): void {
  if (isGuest(ctx)) ctx.forbidden(words, GUESTS_CANNOT)
}

/** The guests in each of these conversations, now. A conversation with none is absent. */
export async function guestsIn(
  { db, tenantId }: Reading,
  channelIds: string[]
): Promise<Map<string, string[]>> {
  const guests = new Map<string, string[]>()
  if (!channelIds.length) return guests
  const m = messagingChannelMembers
  const found = await db
    .select({ channelId: m.channelId, userId: m.userId })
    .from(m)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, m.tenantId),
        eq(tenantUsers.userId, m.userId),
        eq(tenantUsers.role, GUEST_ROLE)
      )
    )
    .where(and(eq(m.tenantId, tenantId), inArray(m.channelId, channelIds)))
    .orderBy(asc(m.createdAt), asc(m.userId))
  for (const { channelId, userId } of found)
    guests.set(channelId, [...(guests.get(channelId) ?? []), userId])
  return guests
}

/** Whether a guest reads what is written there. */
export const hasGuest = async (ctx: Reading, channelId: string): Promise<boolean> =>
  (await guestsIn(ctx, [channelId])).has(channelId)
