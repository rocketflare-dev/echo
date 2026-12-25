/**
 * Ask Echo's one tool: messages the person asking may read, each with a link to it. Offered to the
 * chat alone, in place of `search_knowledge` for what people said, whose results would link to a
 * document rather than the message.
 *
 * Who is asking comes from the request, never from the model, and `findMessages` asks the database
 * what they may read on every call: their public channels, private channels and direct messages as
 * they are now. No role widens it.
 */
import { type AgentToolContext, defineTool, type Tool, toolCtx } from '@rocketflare/kit-sdk/ai'
import {
  ASK_ECHO_RESULTS_MAX,
  ASK_ECHO_SEARCH_TOOL,
  type AskEchoSearchInput,
  type AskEchoSearchOutput,
  askEchoSearchInputSchema,
  askEchoSearchOutputSchema,
} from '@rocketflare/shared/ask-echo/index'
import { MESSAGING_CHANNEL_SUBJECT } from '@rocketflare/shared/messaging/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { and, eq, inArray } from 'drizzle-orm'
import { assertEchoOn } from '../../../ask-echo/public'
import { messagingMessages } from '../../db/schema'
import { findMessages } from '../search/find-messages'
import type { Searcher } from '../search/readable'

/** The most of one message the model is handed. */
const TEXT_MAX = 2_000
const SEARCH_TIMEOUT_MS = 10_000

export async function searchForAskEcho(
  ctx: Searcher,
  { query }: AskEchoSearchInput
): Promise<AskEchoSearchOutput> {
  await assertEchoOn(ctx)
  const { found } = await findMessages(ctx, {
    q: query,
    pool: ASK_ECHO_RESULTS_MAX,
    signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS),
  })
  if (!found.length) return { messages: [] }
  const sent = await ctx.db
    .select({ id: messagingMessages.id, at: messagingMessages.createdAt })
    .from(messagingMessages)
    .where(
      and(
        eq(messagingMessages.tenantId, ctx.tenantId),
        inArray(
          messagingMessages.id,
          found.map(message => message.id)
        )
      )
    )
  const sentAt = new Map(sent.map(row => [row.id, row.at.toISOString()]))
  return askEchoSearchOutputSchema.parse({
    messages: found.flatMap(message => {
      const at = sentAt.get(message.id)
      if (!at) return []
      return {
        href: messageHref(message),
        channel: message.channel.kind === 'dm' ? null : message.channel.name,
        author: message.author,
        sentAt: at,
        text: message.text.slice(0, TEXT_MAX),
      }
    }),
  })
}

export function askEchoTools(context: AgentToolContext): Tool[] {
  const tool = toolCtx(context)
  const userId = tool.requester?.userId
  if (!userId || !tool.can('read', MESSAGING_CHANNEL_SUBJECT)) return []
  const searcher: Searcher = {
    db: tool.db,
    config: tool.config,
    platform: tool.platform,
    actor: tool.actor,
    scope: tool.scope,
    tenantId: tool.tenantId,
    userId,
  }
  return [
    defineTool<AskEchoSearchInput>({
      name: ASK_ECHO_SEARCH_TOOL,
      surfaces: ['chat'],
      description:
        'Search the messages in the channels and direct messages the person asking can read. Use it for anything about what people said, decided or planned. Each result has `href`, the link to that message. An empty `messages` list means nothing they can read matches.',
      schema: askEchoSearchInputSchema,
      egress: false,
      readsContent: true,
      handler: async input => JSON.stringify(await searchForAskEcho(searcher, input)),
    }) as Tool,
  ]
}
