/** Who is writing here, as the live connection tells it, and telling the others. Both stop with the app away. */
import { useMobile, useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { typingKeys } from '@rocketflare/shared/messaging/query-keys'
import {
  createTypingTeller,
  endTyping,
  NOBODY,
  nextTypingEnd,
  sendersSince,
  stillTyping,
  type Typist,
} from '@rocketflare/shared/typing/typists'
import { useEffect, useMemo, useRef } from 'react'
import { AppState } from 'react-native'
import { routes } from '../server/routes'
import type { Place } from './outbox'

/** The others writing here now, in the order they began. */
export function useTypists({ channelId, rootId }: Place, messages: readonly Message[]) {
  const queries = useQueryClient()
  const queryKey = useMemo(() => typingKeys.in(channelId, rootId), [channelId, rootId])
  const held = useQuery<Typist[]>({
    queryKey,
    queryFn: () => queries.getQueryData<Typist[]>(queryKey) ?? NOBODY,
    initialData: NOBODY,
    staleTime: 'static',
  }).data

  const seen = useRef<number>(undefined)
  useEffect(() => {
    const before = seen.current
    const newest = messages.at(-1)?.seq
    if (newest !== undefined) seen.current = newest
    if (before === undefined) return
    const senders = sendersSince(messages, before)
    if (senders.size)
      queries.setQueryData<Typist[]>(queryKey, all => endTyping(all, senders, Date.now()))
  }, [queries, queryKey, messages])

  useEffect(() => {
    if (!held.length) return
    const timer = setTimeout(
      () => queries.setQueryData<Typist[]>(queryKey, all => all && stillTyping(all, Date.now())),
      nextTypingEnd(held, Date.now())
    )
    return () => clearTimeout(timer)
  }, [queries, queryKey, held])

  return held.filter(one => !one.sent)
}

/** `typed` on each change of the text, `stopped` once there is none or it is sent. */
export function useSayTyping({ channelId, rootId }: Place, on: boolean) {
  const { api } = useMobile()
  const teller = useMemo(
    () =>
      createTypingTeller(() => {
        if (!on || AppState.currentState !== 'active') return
        // Nothing is owed to anyone if this is lost.
        api.ask(routes.typing, { params: { id: channelId }, body: { rootId } }).catch(() => {})
      }),
    [api, channelId, rootId, on]
  )
  useEffect(() => teller.cancel, [teller])
  return teller
}
