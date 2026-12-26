/** What is particular to a thread: where it opens, and whether it takes replies. Pure. */
import type { Message } from '@rocketflare/shared/messages/index'
import { openingAt, type PageParam } from '@rocketflare/shared/messages/window'

/** Up to where the reader has read, when there is more. `null`: nothing new, or the server does not say. */
export const threadReadTo = (root: Message | undefined): number | null =>
  root?.thread?.unread ? (root.thread.lastReadSeq ?? null) : null

/** At a linked reply, else the first unread one, else the newest. `root`: the original, if held. */
export function threadOpening(root: Message | undefined, target?: number): PageParam {
  const readTo = threadReadTo(root)
  return openingAt({ unread: readTo !== null, lastReadSeq: readTo ?? 0 }, target)
}

/** Whether the first unread one is among these, and not further up than what is loaded. */
export const reaches = (readTo: number | null, first: number | undefined, hasOlder: boolean) =>
  readTo !== null && (!hasOlder || (first ?? Number.POSITIVE_INFINITY) <= readTo + 1)

/** A deleted message nobody replied to takes no replies. */
export const isClosed = (root: Message | undefined) =>
  root !== undefined && root.deletedAt !== null && !root.thread?.replyCount

export const saysReplies = (count: number) =>
  count === 0 ? 'No replies yet' : `${count} ${count === 1 ? 'reply' : 'replies'}`
