/** Asking Echo from another app, in the person's own conversation with it, and reading its answer there. */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { and, eq } from 'drizzle-orm'
import { messagingChannels, messagingMessages } from '../../db/schema'
import { readableChannel, requireWorkspaceMember } from '../access'
import { openEchoConversation } from '../channels/service'
import { echoDmKey } from '../echo/conversation'
import { toMessage } from '../extras'
import { sendMessage } from '../messages/service'
import { inChannel, selectMessages } from '../store'
import { messageLink, showMessages } from './show'

const LOOK_EVERY_MS = 2000

export async function askEcho(
  ctx: PersonCtx,
  { question, threadId, timeZone }: { question: string; threadId?: string; timeZone?: string },
  via: string
) {
  const { channel } = await openEchoConversation(ctx)
  // Not `fromApp`: this one is meant to ask Echo.
  const { message } = await sendMessage(
    ctx,
    channel.id,
    {
      clientId: crypto.randomUUID(),
      body: question,
      ...(threadId && { rootId: threadId }),
      ...(timeZone && { timeZone }),
    },
    { via }
  )
  return {
    questionId: message.id,
    threadId: message.rootId ?? message.id,
    url: messageLink(ctx, { ...message, rootId: message.rootId ?? message.id }),
  }
}

/** Echo's reply to a question the caller asked in their own conversation with it; any other is a 404. */
async function findReply(ctx: PersonCtx, channelId: string, questionId: string) {
  const [found] = await selectMessages(
    ctx.db,
    ctx.tenantId,
    and(inChannel(ctx.tenantId, channelId), eq(messagingMessages.echoQuestionId, questionId))
  ).limit(1)
  if (!found) ctx.notFound('No question of yours to Echo has that id')
  return found
}

/** The answer as it is now, or once it is there, waiting at most `waitSeconds` for it. */
export async function echoAnswer(
  ctx: PersonCtx,
  { questionId, waitSeconds }: { questionId: string; waitSeconds: number }
) {
  await requireWorkspaceMember(ctx)
  const [own] = await ctx.db
    .select({ id: messagingChannels.id })
    .from(messagingChannels)
    .where(
      and(
        eq(messagingChannels.tenantId, ctx.tenantId),
        eq(messagingChannels.dmKey, echoDmKey(ctx.userId))
      )
    )
  if (!own) ctx.notFound('No question of yours to Echo has that id')
  await readableChannel(ctx, own.id)

  const until = Date.now() + waitSeconds * 1000
  let found = await findReply(ctx, own.id, questionId)
  while (found.message.echoState === 'thinking' && Date.now() + LOOK_EVERY_MS <= until) {
    await new Promise(resolve => setTimeout(resolve, LOOK_EVERY_MS))
    found = await findReply(ctx, own.id, questionId)
  }

  const reply = await toMessage(ctx.db, ctx, found)
  const url = messageLink(ctx, reply)
  if (reply.deletedAt) return { state: 'deleted' as const, url }
  switch (reply.echo?.state) {
    case 'thinking':
      return {
        state: 'working' as const,
        hint: 'Echo is still working, which can take a few minutes. Ask for the answer again.',
        url,
      }
    case 'asking':
      return {
        state: 'needs_approval' as const,
        asks: reply.echo.ask?.question,
        hint: 'Echo waits for the person to approve this. Only they can, by opening the link.',
        url,
      }
    case 'answered': {
      const [shown] = await showMessages(ctx, [reply])
      return {
        state: 'answered' as const,
        text: shown?.text ?? '',
        sources: [
          ...reply.echo.sources.map(source => ({
            title: source.channelName ? `#${source.channelName}` : 'A direct message',
            url: messageLink(ctx, source),
          })),
          ...(reply.echo.documents ?? []).map(({ id, title }) => ({ title, documentId: id })),
        ],
        url,
      }
    }
    default:
      return { state: 'failed' as const, text: reply.body, url }
  }
}
