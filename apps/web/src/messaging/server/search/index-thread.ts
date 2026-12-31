/**
 * One thread as one document of the knowledge index, or none when nothing in it is left.
 *
 * Runs of one thread take turns (an advisory lock held to the commit), and each reads the thread
 * after taking its turn, so a slow run cannot put old text over new. The text is embedded before that, with
 * no transaction open: a model takes a second, and a connection held for it is one nobody else has. A
 * thread that changed meanwhile is embedded again. The document, and the mark's
 * removal, commit together. Sending never waits for a run: the lock is not on the message's row.
 *
 * With no embeddings provider, or while one fails, the thread stays marked and has no document: the
 * message search reads marked threads itself (`find-messages.ts`).
 */
import { tenantDatabase, transaction } from '@rocketflare/kit-sdk/db'
import { ApiError } from '@rocketflare/kit-sdk/errors'
import { type JobHandler, jobCtx } from '@rocketflare/kit-sdk/jobs'
import {
  deleteIngestedDocument,
  ingestDocument,
  prepareIngest,
} from '@rocketflare/kit-sdk/knowledge'
import { tenants } from '@rocketflare/kit-sdk/schema-symbols'
import type { PluginContext } from '@rocketflare/kit-sdk/types'
import {
  INDEX_THREAD_JOB,
  type IndexThreadPayload,
  MESSAGING_ID,
} from '@rocketflare/shared/messaging/index'
import { threadSource } from '@rocketflare/shared/search/index'
import { and, asc, eq, isNotNull, isNull, or, sql } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { ensureAccessGroup } from '../access-group'
import { recordJob } from '../background/record'
import { isEchoConversation } from '../echo/conversation'
import { type Db, inChannel } from '../store'
import { plainText } from './text'

type Jobs = NonNullable<PluginContext['platform']['jobs']>
type HeldJob = Parameters<Jobs['sendBatch']>[0] extends Iterable<infer Job> ? Job : never

/** `waiting`: a long thread the kit's own job finishes indexing; the next sweep clears its mark. */
export type IndexOutcome = 'indexed' | 'removed' | 'current' | 'waiting' | 'no_embeddings'

/** How often a thread that keeps changing is embedded by one run, before it is left to the next. */
const MAX_TRIES = 3

const takeTurn = (tx: Db, rootId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${rootId}, 0))`)

/** The mark on a thread; `undefined` when there is no such thread. */
async function dueRev(db: Db, tenantId: string, { channelId, rootId }: IndexThreadPayload) {
  const [root] = await db
    .select({ due: messagingMessages.indexDueRev })
    .from(messagingMessages)
    .where(
      and(
        inChannel(tenantId, channelId),
        eq(messagingMessages.id, rootId),
        isNull(messagingMessages.rootId)
      )
    )
  return root?.due
}

/** What the thread says now, oldest first, without what was deleted. */
async function threadText(db: Db, tenantId: string, { channelId, rootId }: IndexThreadPayload) {
  const m = messagingMessages
  const said = await db
    .select({ body: m.body })
    .from(m)
    .where(
      and(
        inChannel(tenantId, channelId),
        or(eq(m.id, rootId), eq(m.rootId, rootId)),
        isNull(m.deletedAt),
        // Echo's own messages are never indexed.
        isNull(m.echoState)
      )
    )
    .orderBy(asc(isNotNull(m.rootId)), asc(m.seq))
  const bodies = said.map(message => message.body)
  const asText = await plainText(db, tenantId, bodies)
  return bodies.map(asText).filter(Boolean).join('\n\n')
}

export async function indexThread(
  ctx: PluginContext,
  tenantId: string,
  thread: IndexThreadPayload
): Promise<IndexOutcome> {
  const { channelId, rootId } = thread
  const document = { tenantId, source: threadSource(channelId), externalId: rootId }
  if ((await dueRev(ctx.db, tenantId, thread)) == null) return 'current'
  const [channel] = await ctx.db
    .select({
      kind: messagingChannels.kind,
      name: messagingChannels.name,
      dmKey: messagingChannels.dmKey,
    })
    .from(messagingChannels)
    .where(and(eq(messagingChannels.tenantId, tenantId), eq(messagingChannels.id, channelId)))
  if (!channel) return 'current'
  // A conversation with Echo is never indexed: a mark that reached it is only cleared.
  if (isEchoConversation(channel)) {
    await ctx.db
      .update(messagingMessages)
      .set({ indexDueRev: null })
      .where(and(inChannel(tenantId, channelId), eq(messagingMessages.id, rootId)))
    return 'current'
  }
  // Only a public channel is named: a title is shown wherever the kit lists documents.
  const shared =
    channel.kind === 'public'
      ? { title: `#${channel.name}`, visibility: 'tenant' as const }
      : {
          title: channel.kind === 'dm' ? 'Direct message' : 'Private channel',
          visibility: 'groups' as const,
          groupIds: [await transaction(ctx.db, tx => ensureAccessGroup(tx, tenantId, channelId))],
        }

  // Jobs the kit queues while indexing wait for the commit: they read what it writes.
  const held: HeldJob[] = []
  const { jobs } = ctx.platform
  const holding: Jobs | null = jobs && {
    contracts: jobs.contracts,
    send: async (body, options) => {
      held.push({ body, ...options })
      return body
    },
    sendBatch: async messages => {
      const batch = [...messages]
      held.push(...batch)
      return batch.map(message => message.body)
    },
  }

  /** `changed`: the thread no longer says what was embedded, and nothing was written. */
  const attempt = async (): Promise<IndexOutcome | 'changed'> => {
    const embedded = await threadText(ctx.db, tenantId, thread)
    const prepared = embedded
      ? await prepareIngest(ctx, { ...document, userId: null, text: embedded })
      : undefined
    return transaction(ctx.db, async tx => {
      const inside = { ...ctx, db: tx, platform: { ...ctx.platform, jobs: holding } }
      await takeTurn(tx, rootId)
      const due = await dueRev(tx, tenantId, thread)
      if (due == null) return 'current'
      const text = await threadText(tx, tenantId, thread)
      if (text && text !== embedded) return 'changed'
      if (text) {
        const { status } = await ingestDocument(
          inside,
          { ...document, ...shared, userId: null, text, domain: MESSAGING_ID },
          prepared
        )
        if (status === 'failed') throw new Error('messaging: a thread could not be embedded')
        if (status === 'pending') return 'waiting'
      } else {
        await deleteIngestedDocument(inside, document)
      }
      // Changed again since it was read: still marked, and that change has a job of its own.
      await tx
        .update(messagingMessages)
        .set({ indexDueRev: null })
        .where(
          and(
            inChannel(tenantId, channelId),
            eq(messagingMessages.id, rootId),
            eq(messagingMessages.indexDueRev, due)
          )
        )
      return text ? 'indexed' : 'removed'
    })
  }

  try {
    let outcome = await attempt()
    for (let tries = 1; outcome === 'changed' && tries < MAX_TRIES; tries++)
      outcome = await attempt()
    // Still marked. The queue tries again, and the old document goes, as when embedding fails.
    if (outcome === 'changed') throw new Error('messaging: a thread kept changing while embedded')
    if (held.length) await jobs?.sendBatch(held)
    return outcome
  } catch (err) {
    // The old document may hold what was since deleted or edited, so it does not stay.
    await transaction(ctx.db, async tx => {
      await takeTurn(tx, rootId)
      if ((await dueRev(tx, tenantId, thread)) != null)
        await deleteIngestedDocument({ ...ctx, db: tx }, document)
    })
    if (err instanceof ApiError && err.code === 'ai_not_configured') return 'no_embeddings'
    throw err
  }
}

/** The payload names no workspace, so the channel says which: every query after is that one's. */
export const handleIndexThread: JobHandler<typeof INDEX_THREAD_JOB> = async (job, raw) => {
  const ctx = jobCtx(raw)
  const [channel] = await ctx.db
    .select({ tenantId: messagingChannels.tenantId })
    .from(messagingChannels)
    .innerJoin(
      tenants,
      and(eq(tenants.id, messagingChannels.tenantId), eq(tenants.status, 'active'))
    )
    .where(eq(messagingChannels.id, job.payload.channelId))
  if (!channel) return
  const { tenantId } = channel
  await recordJob(raw, INDEX_THREAD_JOB, { tenantId, channelId: job.payload.channelId }, () =>
    indexThread({ ...ctx, db: tenantDatabase(ctx.db, tenantId) }, tenantId, job.payload)
  )
}
