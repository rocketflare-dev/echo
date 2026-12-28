/** Where a fact kept from chat was said (`@rocketflare/shared/pause-reading`). */
import type { ChatMessage } from '@rocketflare/kit-sdk/ai'
import { allTables } from '@rocketflare/kit-sdk/db'
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import { documents } from '@rocketflare/kit-sdk/schema-symbols'
import type { ChatFactSource } from '@rocketflare/shared/pause-reading/index'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { messagingFactStretches, messagingMessages } from '../../db/schema'
import { readableChannel } from '../access'
import { refuseGuest } from '../guests/rules'
import type { Db } from '../store'

export async function chatFactSource(ctx: RequestCtx): Promise<ChatFactSource> {
  refuseGuest(ctx, 'What Echo keeps belongs to the workspace’s own people')
  const s = messagingFactStretches
  const { knowledgeFacts: facts } = allTables(ctx.db)
  const [found] = await ctx.db
    .select({ channelId: s.channelId, lines: s.lines, at: facts.charStart })
    .from(facts)
    .innerJoin(s, and(eq(s.documentId, facts.documentId), eq(s.tenantId, facts.tenantId)))
    .where(and(eq(facts.tenantId, ctx.tenantId), eq(facts.id, ctx.uuid('factId'))))
    .limit(1)
  if (!found) ctx.notFound('Message not found')
  const { channelId, lines, at } = found
  await readableChannel(ctx, channelId)
  const line = at === null ? lines[0] : lines.find(({ start, end }) => start <= at && at < end)
  const m = messagingMessages
  const [message] = line
    ? await ctx.db
        .select({ messageId: m.id, rootId: m.rootId, seq: m.seq })
        .from(m)
        .where(and(eq(m.tenantId, ctx.tenantId), eq(m.id, line.messageId), isNull(m.deletedAt)))
    : []
  if (!message) ctx.notFound('Message not found')
  return { channelId, ...message }
}

/** Every quote a look-up of facts returned, by the document it was read in. */
function quotesIn(messages: readonly ChatMessage[]): Map<string, Set<string>> {
  const quotes = new Map<string, Set<string>>()
  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object') return
    const { documentId, quote } = value as Record<string, unknown>
    if (typeof documentId === 'string' && typeof quote === 'string')
      quotes.set(documentId, (quotes.get(documentId) ?? new Set()).add(quote))
    for (const one of Object.values(value)) walk(one)
  }
  for (const { content } of messages) {
    if (typeof content === 'string') continue
    for (const block of content) {
      if (block.type !== 'tool_result' || block.isError) continue
      try {
        walk(JSON.parse(block.content))
      } catch {
        // Words, not a list of facts.
      }
    }
  }
  return quotes
}

/** For each of `ids` that is a stretch of chat, the messages that said what Echo was given of it. */
export async function saidIn(
  db: Db,
  tenantId: string,
  ids: readonly string[],
  messages: readonly ChatMessage[]
): Promise<Map<string, string[]>> {
  if (!ids.length) return new Map()
  const s = messagingFactStretches
  const found = await db
    .select({ id: documents.id, content: documents.content, lines: s.lines })
    .from(s)
    .innerJoin(documents, and(eq(documents.id, s.documentId), eq(documents.tenantId, s.tenantId)))
    .where(and(eq(s.tenantId, tenantId), inArray(s.documentId, [...ids])))
  const quotes = quotesIn(messages)
  return new Map(
    found.map(({ id, content, lines }) => {
      const at = [...(quotes.get(id) ?? [])].map(quote => content?.indexOf(quote) ?? -1)
      return [
        id,
        lines
          .filter(({ start, end }) => at.some(one => start <= one && one < end))
          .map(line => line.messageId),
      ]
    })
  )
}
