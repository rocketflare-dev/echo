/**
 * Echo's welcome in a community channel to a guest who has just joined, for everyone there to see. Once for each
 * person: leaving and joining again says nothing more, so nobody fills a channel with it.
 */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { personMention } from '@rocketflare/shared/mentions/index'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { type Db, inChannel } from '../store'

export const welcomeTo = (userId: string) => `👋 ${personMention(userId)} just joined. Welcome!`

/**
 * Under the channel's lock, in the transaction that lets them in. It is named by their mark and reaches nobody as a
 * mention. `null`: they have been welcomed here before, though somebody deleted it.
 */
export async function welcome(
  tx: Db,
  ctx: RequestCtx,
  channelId: string
): Promise<{ seq: number; rev: number } | null> {
  const m = messagingMessages
  const [before] = await tx
    .select({ id: m.id })
    .from(m)
    .where(
      and(inChannel(ctx.tenantId, channelId), isNull(m.authorUserId), eq(m.clientId, ctx.userId))
    )
    .limit(1)
  if (before) return null
  const [place] = await tx
    .update(messagingChannels)
    .set({
      lastSeq: sql`${messagingChannels.lastSeq} + 1`,
      lastRev: sql`${messagingChannels.lastRev} + 1`,
    })
    .where(and(eq(messagingChannels.tenantId, ctx.tenantId), eq(messagingChannels.id, channelId)))
    .returning({ seq: messagingChannels.lastSeq, rev: messagingChannels.lastRev })
  if (!place) ctx.notFound('Channel not found')
  const id = crypto.randomUUID()
  await tx.insert(m).values({
    id,
    tenantId: ctx.tenantId,
    channelId,
    // Whom it welcomes, which is how a second one is known.
    clientId: ctx.userId,
    ...place,
    body: welcomeTo(ctx.userId),
    echoState: 'answered',
    // Echo's messages name the question they answer. This one answers none, so it names itself.
    echoQuestionId: id,
    // Nothing for search to find.
    indexDueRev: null,
  })
  return place
}
