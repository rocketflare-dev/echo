/** Marks a conversation, or a thread in it, read as its messages are shown: on this phone at once. */
import { useLive, useLock, useMobile, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { withRead } from '@rocketflare/shared/channels/unread'
import type { Message } from '@rocketflare/shared/messages/index'
import { noteThreadRead } from '@rocketflare/shared/messaging/cache'
import { useIsFocused } from 'expo-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'
import { routes } from '../server/routes'
import { createReadMarker } from './read-marker'

/** Whether somebody can see this screen: nothing over it, and the app in front and not locked. */
export function useInFront(): boolean {
  const focused = useIsFocused()
  const { covered } = useLock()
  const [active, setActive] = useState(AppState.currentState === 'active')
  useEffect(() => {
    const sub = AppState.addEventListener('change', now => setActive(now === 'active'))
    return () => sub.remove()
  }, [])
  return focused && active && !covered
}

export function useRead({
  channel,
  rootId,
  root,
  ready,
  change,
}: {
  channel: Channel
  rootId: string | null
  /** The thread's original, as it is now. */
  root: Message | undefined
  /** Shown, and up to date with the server. */
  ready: boolean
  change: (change: (channel: Channel) => Channel) => void
}) {
  const { api } = useMobile()
  const queries = useQueryClient()
  const live = useLive()
  const may = useInFront() && ready
  const now = useRef(may)
  now.current = may
  const changed = useRef(change)
  changed.current = change
  const { id } = channel
  /** The server knows a thread was read up to here. */
  const heard = useRef(0)
  const [marker] = useState(() =>
    createReadMarker({
      // What a thread was read up to is not for this to know, so opening one with replies always says.
      reader: rootId ? { ...channel, lastReadSeq: 0 } : channel,
      inFront: () => now.current && AppState.currentState === 'active',
      tell: seq =>
        rootId
          ? api.ask(routes.readThread, { params: { id, messageId: rootId }, body: { seq } })
          : api.ask(routes.readChannel, { params: { id }, body: { seq } }),
      done(seq) {
        if (!rootId) return changed.current(held => withRead(held, seq))
        heard.current = Math.max(heard.current, seq)
        noteThreadRead(queries, { channelId: id, rootId, seq })
      },
    })
  )
  useEffect(() => () => marker.close(), [marker])
  useEffect(() => marker.update(channel), [marker, channel])
  // An answer from before the server heard it can come after, and says unread again.
  const thread = root?.thread
  useEffect(() => {
    if (rootId && thread?.unread && thread.lastSeq <= heard.current)
      noteThreadRead(queries, { channelId: id, rootId, seq: heard.current })
  }, [queries, id, rootId, thread])

  const shown = useRef(0)
  /** Up to here has been on screen. Seen while nobody was looking, it counts once they are. */
  const show = useCallback(
    (seq: number) => {
      shown.current = Math.max(shown.current, seq)
      marker.mark(shown.current)
    },
    [marker]
  )
  // biome-ignore lint/correctness/useExhaustiveDependencies: a request that failed is made again with the connection
  useEffect(() => {
    if (may) marker.mark(shown.current)
  }, [marker, may, live])
  return show
}
