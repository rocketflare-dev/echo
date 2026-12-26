/**
 * Read up to the newest message there was on opening, then up to the newest seen. One request when that
 * moves, not one per message, and only while the screen is in front of someone. Someone who has not
 * joined marks nothing.
 */
import type { Channel } from '@rocketflare/shared/channels/index'

const SETTLE_MS = 250

export type Reader = Pick<Channel, 'isMember' | 'lastReadSeq' | 'unreadMentions'>

export interface MarkerOptions {
  reader: Reader
  /** Whether somebody can see it: the app in front, not locked, and nothing over the screen. */
  inFront(): boolean
  tell(seq: number): Promise<unknown>
  /** The server has heard it. */
  done(seq: number): void
}

export type ReadMarker = ReturnType<typeof createReadMarker>

export function createReadMarker({ reader, inFront, tell, done }: MarkerOptions) {
  let { isMember, unreadMentions } = reader
  // An unread mention is read by saying so again.
  let sent = unreadMentions > 0 ? -1 : reader.lastReadSeq
  let next = 0
  let timer: ReturnType<typeof setTimeout> | undefined

  function flush() {
    clearTimeout(timer)
    timer = undefined
    const seq = next
    const before = sent
    if (seq <= before) return
    sent = seq
    tell(seq).then(
      () => done(seq),
      // Said again the next time the reader moves, or when the connection is back.
      () => {
        if (sent === seq) sent = before
      }
    )
  }

  function mark(seq: number) {
    if (!isMember || seq <= sent || !inFront()) return
    next = Math.max(next, seq)
    timer ??= setTimeout(flush, SETTLE_MS)
  }

  return {
    mark,
    /** An edit can mention the reader in a message they have already read: say again how far they got. */
    update(now: Reader) {
      const more = now.unreadMentions > unreadMentions
      isMember = now.isMember
      unreadMentions = now.unreadMentions
      if (!more || sent <= 0) return
      const seq = sent
      sent = -1
      mark(seq)
    },
    /** What was seen just before leaving still counts. */
    close() {
      if (timer !== undefined) flush()
    },
  }
}
