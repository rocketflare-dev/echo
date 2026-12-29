/** Where channels are and who is in them, for answers that mix channels. */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { channelPictureUrl } from '@rocketflare/shared/channel-settings/index'
import type { Person } from '@rocketflare/shared/channels/index'
import type { MessagePlace } from '@rocketflare/shared/mentions/index'
import { and, asc, eq, inArray, ne } from 'drizzle-orm'
import { type MessagingChannelRow, messagingChannelMembers } from '../db/schema'
import { shownKind } from './community/open'
import { emailSeenBy } from './guests/rules'

/** The other people in each of these direct messages, in one query. */
export async function otherPeople(
  ctx: Pick<RequestCtx, 'db' | 'tenantId' | 'userId'>,
  channelIds: string[]
): Promise<Map<string, Person[]>> {
  const byChannel = new Map<string, Person[]>()
  if (!channelIds.length) return byChannel
  const rows = await ctx.db
    .select({
      channelId: messagingChannelMembers.channelId,
      id: users.id,
      name: users.name,
      email: emailSeenBy(ctx),
      avatarUrl: users.avatarUrl,
    })
    .from(messagingChannelMembers)
    .innerJoin(users, eq(users.id, messagingChannelMembers.userId))
    .where(
      and(
        eq(messagingChannelMembers.tenantId, ctx.tenantId),
        inArray(messagingChannelMembers.channelId, channelIds),
        ne(messagingChannelMembers.userId, ctx.userId)
      )
    )
    .orderBy(asc(users.name), asc(users.email))
  for (const { channelId, ...person } of rows) {
    const list = byChannel.get(channelId)
    if (list) list.push(person)
    else byChannel.set(channelId, [person])
  }
  return byChannel
}

export async function placesOf(
  ctx: RequestCtx,
  channels: MessagingChannelRow[]
): Promise<Map<string, MessagePlace>> {
  const people = await otherPeople(ctx, [
    ...new Set(channels.filter(c => c.kind === 'dm').map(c => c.id)),
  ])
  return new Map(
    channels.map(({ id, kind, isCommunity, name, pictureFileId }) => [
      id,
      {
        id,
        kind: shownKind({ kind, isCommunity }),
        name,
        people: people.get(id) ?? [],
        ...(pictureFileId && { pictureUrl: channelPictureUrl(id, pictureFileId) }),
      },
    ])
  )
}
