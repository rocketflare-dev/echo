/** Who is writing in a channel or thread, as the live connection tells it (`@rocketflare/shared/typing/index`). */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { Message } from '@rocketflare/shared/messages/index'
import { MESSAGING_TYPING_ENTITY } from '@rocketflare/shared/messaging/index'
import { typingHintSchema } from '@rocketflare/shared/typing/index'
import {
  createTypingTeller,
  endTyping,
  heardTyping,
  NOBODY,
  nextTypingEnd,
  sendersSince,
  stillTyping,
  type Typist,
} from '@rocketflare/shared/typing/typists'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { isBlocked, useBlockedIds } from '../blocking/useBlocks'
import { channelUrl } from '../messages/hooks/useMessages'
import { typingKeys } from '../query-keys'

/** Typing is never fetched, so every such event is taken. */
export function takeTyping(
  event: { type: string; payload?: unknown },
  { queryClient, userId }: { queryClient: QueryClient; userId: string }
): boolean {
  if (event.type !== 'entity.changed') return false
  if ((event.payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_TYPING_ENTITY)
    return false
  const hint = typingHintSchema.safeParse(event.payload).data
  if (!hint || hint.person.id === userId || isBlocked(queryClient, hint.person.id)) return true
  queryClient.setQueryData<Typist[]>(typingKeys.in(hint.channelId, hint.rootId), held =>
    heardTyping(held, hint.person, Date.now())
  )
  return true
}

/** The others writing here now, in the order they began. */
export function useTypists(channelId: string, rootId: string | null, messages: Message[]) {
  const client = useQueryClient()
  const { ids: blocked } = useBlockedIds()
  const queryKey = useMemo(() => typingKeys.in(channelId, rootId), [channelId, rootId])
  const held = useQuery<Typist[]>({
    queryKey,
    queryFn: () => NOBODY,
    initialData: NOBODY,
    staleTime: Number.POSITIVE_INFINITY,
  }).data

  // A message from someone ends their typing.
  const seen = useRef<number>(undefined)
  useEffect(() => {
    const before = seen.current
    const newest = messages.at(-1)?.seq
    if (newest !== undefined) seen.current = newest
    if (before === undefined) return
    const senders = sendersSince(messages, before)
    if (!senders.size) return
    client.setQueryData<Typist[]>(queryKey, all => endTyping(all, senders, Date.now()))
  }, [client, queryKey, messages])

  useEffect(() => {
    if (!held.length) return
    const timer = setTimeout(
      () => client.setQueryData<Typist[]>(queryKey, all => all && stillTyping(all, Date.now())),
      nextTypingEnd(held, Date.now())
    )
    return () => clearTimeout(timer)
  }, [client, queryKey, held])

  // One blocked while already writing goes at once.
  return held.filter(one => !one.sent && !blocked.has(one.id))
}

/** Tells the others: `typed` on each change of the text, `stopped` once there is none or it is sent. */
export function useSayTyping(channelId: string, rootId: string | null, on: boolean) {
  const actions = useMemo(() => {
    const teller = createTypingTeller(() => {
      // Nothing is owed to anyone if this is lost.
      api
        .post(`${channelUrl(channelId)}/typing`, { rootId }, { showErrorToast: false })
        .catch(() => {})
    })
    return on ? teller : { ...teller, typed() {} }
  }, [channelId, rootId, on])
  useEffect(() => actions.cancel, [actions])
  return actions
}
