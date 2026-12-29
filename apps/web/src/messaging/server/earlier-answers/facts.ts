/**
 * The kept facts nearest in meaning to a question, for an answer everyone in a public channel reads: only what is open
 * to the whole workspace, and accepted. One that somebody disputes, or that waits for a yes, is not said for them.
 *
 * A fact from chat is answered with the message it was read from, so what holds for a message holds for it: it goes
 * with a deleted message, a channel made private, and an author the reader blocked.
 */
import type { JobCtx } from '@rocketflare/kit-sdk/jobs'
import { documents } from '@rocketflare/kit-sdk/schema-symbols'
import { chatFactsSource } from '@rocketflare/shared/pause-reading/index'
import { and, eq, inArray, sql } from 'drizzle-orm'
import { messagingChannels, messagingFactStretches, messagingMessages } from '../../db/schema'
import { workspaceReach } from '../echo/documents'
import { mayBeShown } from '../noticing/shown'
import type { Searcher } from '../search/readable'
import { dayOf, type EarlierThread } from './threads'

export const FACTS_MAX = 8
const QUOTE_MAX = 300

/** Loaded when used: it reaches the app's list of units, which holds this one. */
export const kitFacts = () => import('@rocketflare/kit-ai/knowledge/facts/nearest')
type Fact = Awaited<ReturnType<Awaited<ReturnType<typeof kitFacts>>['findFacts']>>[number]

export const readableKey = (key: string) => key.replaceAll('_', ' ')
/** `ask-echo.partner` → `partner`. */
const kindOf = (type: string) => readableKey(type.replace(/^.*\./, ''))

/** Which of these documents are stretches of chat, and the message each fact was read from, where the asker may read it. */
async function saidWhere(searcher: Searcher, facts: readonly Fact[]) {
  const { db, tenantId } = searcher
  const s = messagingFactStretches
  const m = messagingMessages
  const ids = [...new Set(facts.map(fact => fact.documentId))]
  const [chats, stretches] = await Promise.all([
    db
      .select({ id: documents.id })
      .from(documents)
      .where(
        and(
          eq(documents.tenantId, tenantId),
          inArray(documents.id, ids),
          sql`starts_with(${documents.source}, ${chatFactsSource('')})`
        )
      ),
    db
      .select({ documentId: s.documentId, lines: s.lines })
      .from(s)
      .where(and(eq(s.tenantId, tenantId), inArray(s.documentId, ids))),
  ])
  const lines = new Map(stretches.map(one => [one.documentId, one.lines]))
  const messageOf = new Map(
    facts.flatMap(({ id, documentId, charStart: at }) => {
      const line =
        at === null
          ? undefined
          : lines.get(documentId)?.find(({ start, end }) => start <= at && at < end)
      return line ? [[id, line.messageId] as const] : []
    })
  )
  const wanted = [...new Set(messageOf.values())]
  const shown = wanted.length
    ? await db
        .select({ messageId: m.id, channelId: m.channelId })
        .from(m)
        .innerJoin(
          messagingChannels,
          and(eq(messagingChannels.tenantId, m.tenantId), eq(messagingChannels.id, m.channelId))
        )
        .where(
          and(
            eq(m.tenantId, tenantId),
            inArray(m.id, wanted),
            eq(messagingChannels.kind, 'public'),
            mayBeShown(searcher)
          )
        )
    : []
  const places = new Map(shown.map(one => [one.messageId, one]))
  return {
    isChat: new Set(chats.map(one => one.id)),
    placeOf: (factId: string) => places.get(messageOf.get(factId) ?? ''),
  }
}

/** Each fact in the form of a thread of one line, so it is judged by the questions that threads are. */
export async function earlierFacts(
  ctx: JobCtx & { tenantId: string },
  searcher: Searcher,
  question: { id: string; text: string }
): Promise<EarlierThread[]> {
  const { db, tenantId } = searcher
  const { factsAreKept } = await import('@rocketflare/kit-ai/knowledge/facts/given-facts')
  if (!(await factsAreKept(db, ctx.config, ctx, tenantId))) return []
  const { findFacts } = await kitFacts()
  const found = await findFacts(
    db,
    ctx.config,
    ctx.platform,
    workspaceReach(tenantId),
    question.text,
    // Several places that say one thing are several facts.
    { limit: FACTS_MAX * 3 }
  )
  const facts = found.filter(fact => fact.state === 'accepted')
  if (!facts.length) return []
  const { isChat, placeOf } = await saidWhere(searcher, facts)
  const threads = new Map<string, EarlierThread>()
  for (const fact of facts) {
    const place = placeOf(fact.id)
    // Read from a message that is gone, or not the asker's to see. What a person typed in its place still stands.
    if (isChat.has(fact.documentId) && !place && fact.sourceKind === 'chat') continue
    if (place?.messageId === question.id) continue
    const { about, key, valueText } = fact
    const words = `${about.name} (${kindOf(about.type)}), ${readableKey(key)}: ${valueText}`
    if (threads.has(words)) continue
    const quote = fact.quote.replace(/\s+/g, ' ').slice(0, QUOTE_MAX)
    threads.set(words, {
      channel: 'What the workspace keeps',
      lines: [
        {
          day: dayOf(fact.at),
          said: quote ? `${words}. From: ${quote}` : words,
          answer: {
            factId: fact.id,
            ...place,
            // A document anybody may open is linked under the reply.
            ...(!isChat.has(fact.documentId) && { documentId: fact.documentId }),
          },
        },
      ],
    })
  }
  return [...threads.values()].slice(0, FACTS_MAX)
}
