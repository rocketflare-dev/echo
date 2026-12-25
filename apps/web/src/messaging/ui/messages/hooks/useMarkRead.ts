/**
 * Read up to the newest message there was on opening, then up to the newest seen. One call when that moves, not one per message, and only
 * while the tab is in front of someone. Someone who has not joined marks nothing.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'
import { channelKeys } from '../../query-keys'
import { channelUrl } from './useMessages'

const SETTLE_MS = 250

export function useMarkRead({ id, isMember, lastReadSeq }: Channel) {
  const client = useQueryClient()
  const sent = useRef(lastReadSeq)
  const next = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const flush = useCallback(() => {
    clearTimeout(timer.current)
    timer.current = undefined
    const seq = next.current
    const before = sent.current
    if (seq <= before) return
    sent.current = seq
    api
      .post(`${channelUrl(id)}/read`, { seq }, { showErrorToast: false })
      .then(() => client.invalidateQueries({ queryKey: channelKeys.list() }))
      // Asked again the next time the reader moves.
      .catch(() => {
        if (sent.current === seq) sent.current = before
      })
  }, [client, id])

  useEffect(
    () => () => {
      if (timer.current !== undefined) flush()
    },
    [flush]
  )

  return useCallback(
    (seq: number) => {
      if (!isMember || document.visibilityState !== 'visible' || seq <= sent.current) return
      next.current = Math.max(next.current, seq)
      timer.current ??= setTimeout(flush, SETTLE_MS)
    },
    [isMember, flush]
  )
}
