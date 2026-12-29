/**
 * Read up to the newest message there was on opening, then up to the newest seen, in a channel or
 * a thread, and only while the tab is in front of someone (a thread also wants the window focused).
 * Someone who has not joined marks nothing.
 *
 * The channel's mark goes at once on screen. The server is told of the first message at once, and of what follows every
 * `REPORT_MS`: in a busy channel every reader would else make a request, and a call to their other tabs, for each message.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { noteRead } from '../../channels/read'
import { patchMessage } from '../cache'
import { channelUrl } from './useMessages'

const SETTLE_MS = 250
/** Shorter than the 4 seconds a notification waits, or people are notified of what they are looking at. */
const REPORT_MS = 3000

export function useMarkRead(
  { id, isMember, lastReadSeq, unreadMentions }: Channel,
  rootId: string | null
) {
  const client = useQueryClient()
  // A thread's answer has no place read up to, so opening one always says. An unread mention is
  // read by saying so again.
  const sent = useRef(rootId || unreadMentions > 0 ? -1 : lastReadSeq)
  const next = useRef(0)
  const toldAt = useRef(Number.NEGATIVE_INFINITY)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const seq = next.current
    const before = sent.current
    if (seq <= before) return
    sent.current = seq
    toldAt.current = Date.now()
    const path = rootId ? `/messages/${rootId}/thread/read` : '/read'
    api
      .post(`${channelUrl(id)}${path}`, { seq }, { showErrorToast: false })
      .then(() => {
        if (rootId)
          patchMessage(client, id, rootId, message =>
            message.thread?.unread
              ? { ...message, thread: { ...message.thread, unread: false } }
              : message
          )
      })
      // Asked again the next time the reader moves.
      .catch(() => {
        if (sent.current === seq) sent.current = before
      })
  }, [client, id, rootId])

  // Leaving the channel, or the tab, does not wait.
  useEffect(() => {
    const now = () => {
      if (timer.current !== undefined) flush()
    }
    const hidden = () => {
      if (document.visibilityState !== 'visible') now()
    }
    document.addEventListener('visibilitychange', hidden)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      now()
    }
  }, [flush])

  const mark = useCallback(
    (seq: number) => {
      if (!isMember || document.visibilityState !== 'visible' || seq <= sent.current) return
      if (rootId && !document.hasFocus()) return
      next.current = Math.max(next.current, seq)
      const wait = Math.max(SETTLE_MS, toldAt.current + REPORT_MS - Date.now())
      timer.current ??= setTimeout(flush, wait)
      if (!rootId) noteRead(client, id, next.current)
    },
    [client, id, isMember, rootId, flush]
  )

  // An edit can mention the reader in a message they have already read: say again how far they got.
  const mentions = useRef(unreadMentions)
  useEffect(() => {
    const more = unreadMentions > mentions.current
    mentions.current = unreadMentions
    if (!more || sent.current <= 0) return
    const seq = sent.current
    sent.current = -1
    mark(seq)
  }, [unreadMentions, mark])

  return mark
}
