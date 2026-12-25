/**
 * Read up to the newest message there was on opening, then up to the newest seen, in a channel or
 * a thread. One call when that moves, not one per message, and only while the tab is in front of
 * someone (a thread also wants the window focused). Someone who has not joined marks nothing.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { channelKeys, mentionKeys, threadKeys } from '../../query-keys'
import { patchMessage } from '../cache'
import { channelUrl } from './useMessages'

const SETTLE_MS = 250

export function useMarkRead(
  { id, isMember, lastReadSeq, unreadMentions }: Channel,
  rootId: string | null
) {
  const client = useQueryClient()
  // A thread's answer has no place read up to, so opening one always says. An unread mention is
  // read by saying so again.
  const sent = useRef(rootId || unreadMentions > 0 ? -1 : lastReadSeq)
  const next = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const seq = next.current
    const before = sent.current
    if (seq <= before) return
    sent.current = seq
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
        void client.invalidateQueries({ queryKey: mentionKeys.all })
        void client.invalidateQueries({ queryKey: threadKeys.all })
        return client.invalidateQueries({ queryKey: channelKeys.list() })
      })
      // Asked again the next time the reader moves.
      .catch(() => {
        if (sent.current === seq) sent.current = before
      })
  }, [client, id, rootId])

  useEffect(
    () => () => {
      if (timer.current !== undefined) flush()
    },
    [flush]
  )

  const mark = useCallback(
    (seq: number) => {
      if (!isMember || document.visibilityState !== 'visible' || seq <= sent.current) return
      if (rootId && !document.hasFocus()) return
      next.current = Math.max(next.current, seq)
      timer.current ??= setTimeout(flush, SETTLE_MS)
    },
    [isMember, rootId, flush]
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
