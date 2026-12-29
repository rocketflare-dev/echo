/**
 * What the workspace decided, for the look for an earlier answer. Each decision that holds is a thread of its own, with what it is
 * about before it; one that was replaced or is over is no answer anywhere. They are read by id, so one recorded a moment ago counts,
 * before the index has its thread.
 */
import { users } from '@rocketflare/kit-sdk/schema-symbols'
import { and, eq, inArray } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { recordedIn } from '../decisions/standing'
import { mayBeShown } from '../noticing/shown'
import type { Searcher } from '../search/readable'
import { plainText } from '../search/text'
import { asSaid, dayOf, type EarlierLine, type EarlierThread, isOnlyAsked } from './threads'

/** Of the channel it is asked in, the newest, whatever the search found. */
const NEWEST = 10
export const DECISIONS_MAX = 15
const NO_LONGER = 'No longer holds: '

const m = messagingMessages
const c = messagingChannels

/** The messages the asker may read, of public channels alone: everyone in the channel reads the reply. */
async function readPublic(searcher: Searcher, ids: readonly string[]) {
  const { db, tenantId } = searcher
  if (!ids.length) return new Map<string, never>()
  const rows = await db
    .select({ id: m.id, body: m.body, author: users.name, channel: c.name })
    .from(m)
    .innerJoin(c, and(eq(c.tenantId, m.tenantId), eq(c.id, m.channelId)))
    .leftJoin(users, eq(users.id, m.authorUserId))
    .where(
      and(
        eq(m.tenantId, tenantId),
        inArray(m.id, [...new Set(ids)]),
        eq(c.kind, 'public'),
        mayBeShown(searcher)
      )
    )
  const asText = await plainText(
    db,
    tenantId,
    rows.map(row => row.body),
    searcher,
    false
  )
  return new Map(
    rows.map(row => [row.id, { ...row, text: asText(row.body).split(/\s+/).join(' ') }] as const)
  )
}

/** The decisions that hold, and `found` with what they settle taken out of its answers. */
export async function withDecisions(
  searcher: Searcher,
  question: { channelId: string; at: Date },
  found: EarlierThread[]
): Promise<EarlierThread[]> {
  const places = found.flatMap(thread => thread.lines.map(line => line.answer))
  const recorded = await recordedIn(searcher.db, searcher.tenantId, [
    question.channelId,
    ...places.flatMap(place => place.channelId ?? []),
  ])
  if (!recorded.size) return found
  const near = places.flatMap(({ messageId = '' }) => {
    const one = recorded.get(messageId)
    return one ? [one.replacedBy ?? messageId] : []
  })
  const newest = [...recorded.values()]
    .filter(one => one.channelId === question.channelId && !one.replacedBy && !one.over)
    .slice(-NEWEST)
    .reverse()
  const decided = [...new Set([...near, ...newest.map(one => one.messageId)])]
    .flatMap(id => recorded.get(id) ?? [])
    .filter(one => !one.over && one.at < question.at)
    .slice(0, DECISIONS_MAX)
  const messages = await readPublic(
    searcher,
    decided.flatMap(one => [one.messageId, one.rootId ?? [], one.replaces ?? []].flat())
  )
  const threads = decided.flatMap((one): EarlierThread[] => {
    const message = messages.get(one.messageId)
    if (!message?.text) return []
    const day = dayOf(one.at)
    const context = (id: string | null, mark = ''): EarlierLine[] => {
      const line = messages.get(id ?? '')
      if (!line?.text) return []
      return [{ answer: {}, day, said: mark + asSaid(line.author, line.text), context: true }]
    }
    return [
      {
        channel: `#${message.channel}`,
        decided: true,
        lines: [
          ...(one.rootId === one.replaces ? [] : context(one.rootId)),
          ...context(one.replaces, NO_LONGER),
          {
            answer: { messageId: one.messageId, channelId: one.channelId },
            day,
            said: asSaid(message.author, one.words ?? message.text),
          },
        ],
      },
    ]
  })
  const own = new Set(threads.flatMap(({ lines }) => lines.at(-1)?.answer.messageId ?? []))
  const rest = found.flatMap((thread): EarlierThread[] => {
    const lines = thread.lines.map((line): EarlierLine => {
      const { messageId = '', factId } = line.answer
      const decision = recorded.get(messageId)
      if (decision?.replacedBy || decision?.over)
        return { ...line, said: NO_LONGER + line.said, context: true }
      return own.has(messageId) && !factId ? { ...line, context: true } : line
    })
    // The question a decision settled is left on its own once that is taken out.
    const left = lines.filter(line => !line.context)
    return !left.length || isOnlyAsked(left) ? [] : [{ ...thread, lines }]
  })
  return [...threads, ...rest]
}
