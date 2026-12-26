/** Reading a thread, on the original that shows it. Pure. */
import type { Message } from '../messages/index'

/** The original once its thread is read up to `seq`. Newer replies leave it unread. */
export function withThreadRead(root: Message, seq: number): Message {
  const { thread } = root
  if (!thread?.unread) return root
  const lastReadSeq = Math.max(thread.lastReadSeq ?? 0, seq)
  return { ...root, thread: { ...thread, lastReadSeq, unread: thread.lastSeq > seq } }
}
