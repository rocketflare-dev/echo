/**
 * What an account being deleted leaves in one workspace. Each step looks for what is still there, so all of
 * it may stop anywhere and run again. Stored bytes go before the commit that forgets their keys: a failure
 * leaves the rows, and the next run finds them.
 */
import { transaction } from '@rocketflare/kit-sdk/db'
import { ConflictError, NotFoundError } from '@rocketflare/kit-sdk/errors'
import { nudgeEntity } from '@rocketflare/kit-sdk/events'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import type { JobCtx } from '@rocketflare/kit-sdk/jobs'
import type { StepRealtime } from '@rocketflare/kit-sdk/realtime-step'
import { agentRuns, files, groups } from '@rocketflare/kit-sdk/schema-symbols'
import { ECHO_AGENT } from '@rocketflare/shared/at-echo/index'
import { CHANNEL_PICTURE_TARGET } from '@rocketflare/shared/channel-settings/index'
import { MESSAGE_FILE_TARGET } from '@rocketflare/shared/files/index'
import { INDEX_THREAD_JOB } from '@rocketflare/shared/messaging/index'
import {
  and,
  asc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  not,
  or,
  type SQL,
  sql,
} from 'drizzle-orm'
import {
  messagingChannels,
  messagingFiles,
  messagingMessages,
  messagingReports,
} from '../../db/schema'
import { echoDmKey } from '../echo/conversation'
import { removeSentFiles } from '../files/service'
import { deleteStored } from '../files/thumbnail'
import { type Erased, eraseReportedMessage } from '../messages/service'
import { nudgeMentioned, nudgeMessages } from '../nudges'
import { INDEX_DELAY_SECONDS } from '../search/mark'
import { type Db, inChannel } from '../store'

/** Messages erased under one channel's lock: everyone writing there waits for it. */
const MESSAGES_PER_TURN = 50
const FILES_PER_TURN = 200
const THREADS_PER_BATCH = 500

/** One workspace of the person's: the parts of a request that the code it shares with requests reads. */
export type Leaving = RequestCtx & { step: StepRealtime; checkTime: () => void }

export function leavingCtx(
  ctx: JobCtx,
  step: StepRealtime,
  where: { tenantId: string; userId: string; db: Db; checkTime: () => void }
): Leaving {
  return {
    ...ctx,
    ...where,
    step,
    realtime: step.realtime,
    defer: step.realtime.defer,
    nudge: (entity: string, id?: string) => nudgeEntity(step.realtime, where.tenantId, entity, id),
    notFound: (message: string): never => {
      throw new NotFoundError(message)
    },
    conflict: (message: string, code?: string): never => {
      throw new ConflictError(message, code)
    },
  } as unknown as Leaving
}

/** Their conversation with Echo: its messages, files, channel and hidden group. Its records go with the membership. */
export async function deleteEchoConversation(ctx: Leaving): Promise<void> {
  const { tenantId, userId } = ctx
  await transaction(ctx.db, async tx => {
    const [channel] = await tx
      .select({ id: messagingChannels.id, groupId: messagingChannels.accessGroupId })
      .from(messagingChannels)
      .where(
        and(
          eq(messagingChannels.tenantId, tenantId),
          eq(messagingChannels.dmKey, echoDmKey(userId))
        )
      )
      .for('update')
    if (!channel) return
    const keys = await removeSentFiles(tx, ctx, channel.id)
    if (keys.length) await deleteStored(ctx.storage(), keys)
    await tx.delete(messagingMessages).where(inChannel(tenantId, channel.id))
    await tx
      .delete(messagingChannels)
      .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channel.id)))
    if (channel.groupId)
      await tx
        .delete(groups)
        .where(and(eq(groups.tenantId, tenantId), eq(groups.id, channel.groupId)))
  })
}

/** What Echo's runs for them kept: the questions, what it read as them, and its drafts. */
export async function deleteEchoRuns({ db, tenantId, userId }: Leaving): Promise<void> {
  await db
    .delete(agentRuns)
    .where(
      and(
        eq(agentRuns.tenantId, tenantId),
        eq(agentRuns.requestedByUserId, userId),
        eq(agentRuns.agentKey, ECHO_AGENT)
      )
    )
}

/**
 * Echo's answers that only they could read, and with `own` everything they said, as deleting each one
 * does. Those answers go either way: nobody is left who may read them.
 */
export async function deleteMessages(ctx: Leaving, own: boolean): Promise<void> {
  const m = messagingMessages
  const theirs = or(
    eq(m.privateToUserId, ctx.userId),
    own ? eq(m.authorUserId, ctx.userId) : undefined
  )
  for (;;) {
    ctx.checkTime()
    const [next] = await ctx.db
      .select({ channelId: m.channelId })
      .from(m)
      .where(and(eq(m.tenantId, ctx.tenantId), isNull(m.deletedAt), theirs))
      .limit(1)
    if (!next) return
    await eraseTurn(ctx, next.channelId, theirs)
  }
}

async function eraseTurn(ctx: Leaving, channelId: string, theirs: SQL | undefined): Promise<void> {
  const m = messagingMessages
  const erased = await transaction(ctx.db, async tx => {
    const found = await tx
      .select({ id: m.id })
      .from(m)
      .where(and(inChannel(ctx.tenantId, channelId), isNull(m.deletedAt), theirs))
      .orderBy(asc(m.id))
      .limit(MESSAGES_PER_TURN)
    const gone: Erased[] = []
    for (const { id } of found) {
      const one = await eraseReportedMessage(tx, ctx, channelId, id)
      if (one) gone.push(one)
    }
    const keys = gone.flatMap(one => one.keys)
    if (keys.length) await deleteStored(ctx.storage(), keys)
    return gone
  })
  const [first] = erased
  if (!first) return
  await queueThreads(
    ctx,
    erased.map(one => ({ channelId, rootId: one.rootId ?? one.messageId }))
  )
  await nudgeMessages(ctx, first.channel)
  nudgeMentioned(ctx, [...new Set(erased.flatMap(one => one.lost))])
  await ctx.step.settle()
}

/** A thread that is not queued keeps its mark, and the hourly sweep finds it. */
async function queueThreads(
  ctx: Leaving,
  threads: { channelId: string; rootId: string }[]
): Promise<void> {
  const once = [...new Map(threads.map(thread => [thread.rootId, thread])).values()]
  for (let at = 0; at < once.length; at += THREADS_PER_BATCH)
    await ctx.enqueueMany(
      once.slice(at, at + THREADS_PER_BATCH).map(payload => ({ type: INDEX_THREAD_JOB, payload })),
      { delaySeconds: INDEX_DELAY_SECONDS }
    )
}

/** Reports keep what was said, and nobody's name once their account is gone. */
export async function unnameReports({ db, tenantId, userId }: Leaving): Promise<void> {
  const { message } = messagingReports
  await db
    .update(messagingReports)
    .set({
      message: sql`jsonb_set(${message}, '{mentions}', coalesce((
        select jsonb_agg(one) from jsonb_array_elements(${message} -> 'mentions') one
        where one ->> 'id' <> ${userId}), '[]'::jsonb))`,
    })
    .where(
      and(
        eq(messagingReports.tenantId, tenantId),
        sql`${message} -> 'mentions' @> ${JSON.stringify([{ id: userId }])}::jsonb`
      )
    )
}

/**
 * Their photo and what they uploaded and never sent are deleted. The rest is the workspace's (files in
 * messages, the Knowledge base's originals, a channel's picture) and passes to `heirId`, since a file goes
 * with its owner's account. With nobody to pass it to, nobody can open it either, so it is deleted.
 */
export async function settleFiles(ctx: Leaving, heirId: string | null): Promise<void> {
  const { db, tenantId } = ctx
  const own = eq(files.ownerUserId, ctx.userId)
  const sent = exists(
    db
      .select({ one: sql`1` })
      .from(messagingFiles)
      .where(
        and(
          eq(messagingFiles.tenantId, tenantId),
          eq(messagingFiles.fileId, files.id),
          isNotNull(messagingFiles.messageId)
        )
      )
  )
  const shown = exists(
    db
      .select({ one: sql`1` })
      .from(messagingChannels)
      .where(
        and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.pictureFileId, files.id))
      )
  )
  const theirsAlone = or(
    eq(files.scope, 'avatars'),
    and(eq(files.scope, MESSAGE_FILE_TARGET), not(sent)),
    and(eq(files.scope, CHANNEL_PICTURE_TARGET), not(shown))
  )
  for (;;) {
    ctx.checkTime()
    const gone = await transaction(db, async tx => {
      const stale = await tx
        .select({ id: files.id, key: files.key })
        .from(files)
        .where(and(eq(files.tenantId, tenantId), own, heirId ? theirsAlone : undefined))
        .limit(FILES_PER_TURN)
        .for('update')
      if (!stale.length) return 0
      await deleteStored(
        ctx.storage(),
        stale.map(file => file.key)
      )
      await tx.delete(files).where(
        and(
          eq(files.tenantId, tenantId),
          own,
          inArray(
            files.id,
            stale.map(file => file.id)
          )
        )
      )
      return stale.length
    })
    if (gone < FILES_PER_TURN) break
  }
  if (heirId)
    await db
      .update(files)
      .set({ ownerUserId: heirId })
      .where(and(eq(files.tenantId, tenantId), own))
}

/**
 * Threads that name them hold the name in the index, which leaves it out of anybody no longer in the
 * workspace: index those again. After the membership has ended.
 */
export async function indexWithoutName(ctx: Leaving): Promise<void> {
  const m = messagingMessages
  const named = ctx.db
    .select({ id: sql`coalesce(${m.rootId}, ${m.id})` })
    .from(m)
    .where(and(eq(m.tenantId, ctx.tenantId), sql`strpos(${m.body}, ${ctx.userId}) > 0`))
  const marked = await ctx.db
    .update(m)
    // A mark no other change makes, so an index run that read the thread before this cannot clear it.
    .set({ indexDueRev: sql`-1 - floor(random() * 1000000000000)::bigint` })
    .where(and(eq(m.tenantId, ctx.tenantId), isNull(m.rootId), inArray(m.id, named)))
    .returning({ channelId: m.channelId, rootId: m.id })
  await queueThreads(ctx, marked)
  // The text facts were read from names who spoke: written again without them, by the hourly sweep.
  await ctx.db.execute(sql`update messaging_fact_stretches s
    set due_rev = -1 - floor(random() * 1000000000000)::bigint, updated_at = now() - interval '1 day'
    where s.tenant_id = ${ctx.tenantId}::uuid and exists (
      select 1 from jsonb_array_elements(s.lines) line
      inner join messaging_messages m on m.id = (line ->> 'messageId')::uuid and m.tenant_id = s.tenant_id
      where m.author_user_id = ${ctx.userId}::uuid or strpos(m.body, ${ctx.userId}) > 0)`)
}
