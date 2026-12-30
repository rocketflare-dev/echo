/** What another app is given of a conversation: plain words, who said them, and a link to each place. */
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { personName } from '@rocketflare/shared/channels/names'
import type { Message } from '@rocketflare/shared/messages/index'
import { openMessagePath } from '@rocketflare/shared/notifications/index'
import { listBlocks } from '../blocking/service'
import { plainText } from '../search/text'

/** Of the messages in one answer: well under what the server cuts an answer at, which would break it. */
const TEXT_MAX_CHARS = 40_000

export const linkTo = (ctx: PersonCtx, path: string) =>
  `${ctx.config.APP_URL}${openMessagePath(ctx.tenantId, path)}`

export function messageLink(
  ctx: PersonCtx,
  { channelId, rootId, seq }: Pick<Message, 'channelId' | 'rootId' | 'seq'>
): string {
  return linkTo(ctx, `/channels/${channelId}?${rootId ? `thread=${rootId}&` : ''}message=${seq}`)
}

export interface ShownMessage {
  id: string
  /** Its place: ask for what is `before` it. */
  seq: number
  at: Date
  from: string
  /** Another system wrote it, not a person: its words may be outsiders'. */
  app?: true
  /** A person posted it through this connected app. */
  via?: string
  text: string
  files?: string[]
  replies?: number
  url: string
}

/** `messages` as they are read out. A person the reader blocked is passed over in words, as on the page. */
export async function showMessages(ctx: PersonCtx, messages: Message[]): Promise<ShownMessage[]> {
  const [asText, blocks] = await Promise.all([
    plainText(
      ctx.db,
      ctx.tenantId,
      messages.map(message => message.body),
      ctx
    ),
    listBlocks(ctx),
  ])
  const blocked = new Set(blocks.map(person => person.id))
  return messages.map(message => {
    const { author, echo, deletedAt } = message
    const hidden = deletedAt
      ? '(deleted)'
      : author && blocked.has(author.id)
        ? '(from someone you have blocked)'
        : echo?.state === 'thinking' || echo?.state === 'asking'
          ? '(still being written)'
          : null
    return {
      id: message.id,
      seq: message.seq,
      at: message.createdAt,
      from: echo ? ECHO_NAME : author ? personName({ ...author, email: '' }) : 'Someone who left',
      ...(message.app && { app: true as const }),
      ...(message.via && { via: message.via }),
      text: hidden ?? asText(message.body),
      ...(!hidden && message.files.length && { files: message.files.map(file => file.name) }),
      ...(message.thread?.replyCount && { replies: message.thread.replyCount }),
      url: messageLink(ctx, message),
    }
  })
}

/** The newest of these that fit in one answer, oldest first, and whether any were left out. */
export function newestThatFit(messages: ShownMessage[]) {
  let room = TEXT_MAX_CHARS
  let from = messages.length
  while (from > 0) {
    room -= JSON.stringify(messages[from - 1]).length
    // One always fits: a message has a limit of its own.
    if (room < 0 && from < messages.length) break
    from--
  }
  return { items: messages.slice(from), cut: from > 0 }
}
