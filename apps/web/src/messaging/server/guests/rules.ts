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
  notInArray,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import { alias } from 'drizzle-orm/pg-core'
import {
  type MessagingChannelRow,
  messagingChannelMembers,
  messagingChannels,
} from '../../db/schema'
import { isOpenToMembers } from '../community/open'

type Reading = Pick<RequestCtx, 'db' | 'tenantId'>
/** Whose eyes a condition is asked for: a request's, or a search's or a job's. */
type Reader = Pick<RequestCtx, 'db' | 'tenantId' | 'userId'>

/**
 * For a query with the person's `tenant_users` row in its `from`: they are no guest. A guest opens no public channel by its
 * being public, only by being in it, and asks Echo nothing.
 */
export const isNoGuest = ne(tenantUsers.role, GUEST_ROLE)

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

/** For a query with `messaging_channels` in its `from`: the channels the reader reads without having joined. */
export const readsUnjoined = (ctx: Reader) => and(isOpenToMembers, not(readerIsGuest(ctx)))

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
 * For a condition: these two are both in a conversation that not everyone may join. Sharing a community channel,
 * which anyone on the internet may, is enough to know of somebody and not to be told more about them.
 */
function shareOrdinary(
  { db, tenantId }: Reading,
  one: AnyColumn | SQL | string,
  other: AnyColumn | SQL | string
) {
  const mine = alias(messagingChannelMembers, 'mine')
  const theirs = alias(messagingChannelMembers, 'theirs')
  const shared = alias(messagingChannels, 'shared')
  return exists(
    db
      .select({ one: sql`1` })
      .from(mine)
      .innerJoin(
        theirs,
        and(eq(theirs.tenantId, mine.tenantId), eq(theirs.channelId, mine.channelId))
      )
      .innerJoin(shared, and(eq(shared.tenantId, mine.tenantId), eq(shared.id, mine.channelId)))
      .where(
        and(
          eq(mine.tenantId, tenantId),
          sql`${mine.userId} = ${one}`,
          sql`${theirs.userId} = ${other}`,
          eq(shared.isCommunity, false)
        )
      )
  )
}

/**
 * Beside `knownTo`: whether the reader is told this person's role, presence and status. A guest is, of
 * themselves and of whoever they share an ordinary conversation with.
 */
export const toldAboutTo = (ctx: Reader, person: AnyColumn | SQL) =>
  or(
    not(readerIsGuest(ctx)),
    sql`${person} = ${ctx.userId}`,
    shareOrdinary(ctx, ctx.userId, person)
  )

/**
 * `toldAboutTo` from the other side, for whom to tell: with a `tenant_users` row in the query's `from`, whether
 * that person is told about this one.
 */
export const mayBeToldAbout = (ctx: Reading, userId: string) =>
  or(
    ne(tenantUsers.role, GUEST_ROLE),
    eq(tenantUsers.userId, userId),
    shareOrdinary(ctx, userId, tenantUsers.userId)
  )

/** A person's address as this reader gets it: a guest is given nobody's. */
export const emailSeenBy = (ctx: Reader) =>
  sql<string>`case when ${readerIsGuest(ctx)} then '' else ${users.email} end`

/**
 * 403 where a guest among these people shares no channel with one of the others, who is still in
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
            -- Sharing a channel anyone may join is no reason to be written to.
            and c.kind <> 'dm' and not c.is_community
        )
      limit 1`)
  )
  if (!found.length) return
  await unless?.()
  ctx.forbidden('A guest can write only to people who share a channel with them', GUEST_NOT_SHARED)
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
  // `offset 0` has the workspace's guests read first, then where each of them is. Joined directly, Postgres may read
  // every member of every one of these channels: its statistics count the guests of all workspaces together.
  const found = rows<{ channelId: string; userId: string }>(
    await db.execute(sql`
      select placed.channel_id as "channelId", placed.user_id as "userId"
      from (
        select ${tenantUsers.userId} as user_id from ${tenantUsers}
        where ${and(eq(tenantUsers.tenantId, tenantId), eq(tenantUsers.role, GUEST_ROLE))}
        offset 0
      ) guest
      cross join lateral (
        select ${m.channelId} as channel_id, ${m.userId} as user_id, ${m.createdAt} as created_at from ${m}
        where ${and(eq(m.tenantId, tenantId), eq(m.userId, sql`guest.user_id`), inArray(m.channelId, channelIds))}
        offset 0
      ) placed
      order by placed.created_at, placed.user_id`)
  )
  for (const { channelId, userId } of found)
    guests.set(channelId, [...(guests.get(channelId) ?? []), userId])
  return guests
}

/** The workspace's own people in each of these community channels, now. */
export async function teamIn(
  { db, tenantId }: Reading,
  channels: Pick<MessagingChannelRow, 'id' | 'isCommunity'>[]
): Promise<Map<string, string[]>> {
  const team = new Map<string, string[]>()
  const ids = channels.filter(c => c.isCommunity).map(c => c.id)
  if (!ids.length) return team
  const m = messagingChannelMembers
  const found = await db
    .select({ channelId: m.channelId, userId: m.userId })
    .from(m)
    .innerJoin(
      tenantUsers,
      and(
        eq(tenantUsers.tenantId, m.tenantId),
        eq(tenantUsers.userId, m.userId),
        notInArray(tenantUsers.role, [GUEST_ROLE, 'support'])
      )
    )
    .where(and(eq(m.tenantId, tenantId), inArray(m.channelId, ids)))
    .orderBy(asc(m.createdAt), asc(m.userId))
  for (const { channelId, userId } of found)
    team.set(channelId, [...(team.get(channelId) ?? []), userId])
  return team
}

/**
 * Whether a guest reads what is written there. A community channel always counts, with none in it yet: whoever
 * joins later reads what was said before.
 */
export async function hasGuest({ db, tenantId }: Reading, channelId: string): Promise<boolean> {
  const c = messagingChannels
  const m = messagingChannelMembers
  const [found] = await db
    .select({ id: c.id })
    .from(c)
    .where(
      and(
        eq(c.tenantId, tenantId),
        eq(c.id, channelId),
        or(
          eq(c.isCommunity, true),
          exists(
            db
              .select({ one: sql`1` })
              .from(m)
              .innerJoin(
                tenantUsers,
                and(
                  eq(tenantUsers.tenantId, m.tenantId),
                  eq(tenantUsers.userId, m.userId),
                  eq(tenantUsers.role, GUEST_ROLE)
                )
              )
              .where(and(eq(m.tenantId, tenantId), eq(m.channelId, channelId)))
          )
        )
      )
    )
    .limit(1)
  return Boolean(found)
}
