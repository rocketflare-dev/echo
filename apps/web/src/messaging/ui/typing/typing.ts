/** Who is writing in a channel or thread, as the live connection tells it (`@rocketflare/shared/typing/index`). */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import type { Message } from '@rocketflare/shared/messages/index'
import { MESSAGING_TYPING_ENTITY } from '@rocketflare/shared/messaging/index'
import {
  TYPING_AGAIN_MS,
  TYPING_SHOWN_MS,
  typingHintSchema,
} from '@rocketflare/shared/typing/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'
import { channelUrl } from '../messages/hooks/useMessages'
import { typingKeys } from '../query-keys'

interface Typist {
  id: string
  name: string | null
  until: number
  /** Their message has just come: word of the typing before it may still be on its way. */
  sent?: boolean
}
const NOBODY: Typist[] = []
const SENT_MS = 2000

/** Someone who writes a word and sends it is not announced. */
const FIRST_MS = 1000

/** Typing is never fetched, so every such event is taken. */
export function takeTyping(
  event: { type: string; payload?: unknown },
  { queryClient, userId }: { queryClient: QueryClient; userId: string }
): boolean {
  if (event.type !== 'entity.changed') return false
  if ((event.payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_TYPING_ENTITY)
    return false
  const hint = typingHintSchema.safeParse(event.payload).data
  if (!hint || hint.person.id === userId) return true
  const now = Date.now()
  queryClient.setQueryData<Typist[]>(typingKeys.in(hint.channelId, hint.rootId), held => {
    const all = (held ?? NOBODY).filter(one => one.until > now)
    const known = all.find(one => one.id === hint.person.id)
    if (known?.sent) return all
    const typist = { ...hint.person, until: now + TYPING_SHOWN_MS }
    // In place, so the names do not change order as they type.
    return known ? all.map(one => (one === known ? typist : one)) : [...all, typist]
  })
  return true
}

/** The others writing here now, in the order they began. */
export function useTypists(channelId: string, rootId: string | null, messages: Message[]) {
  const client = useQueryClient()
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
    const senders = new Set(messages.filter(m => m.seq > before).map(m => m.author?.id))
    if (!senders.size) return
    const until = Date.now() + SENT_MS
    client.setQueryData<Typist[]>(queryKey, all => [
      ...(all ?? NOBODY).filter(one => !senders.has(one.id)),
      ...[...senders].flatMap(id => (id ? [{ id, name: null, until, sent: true }] : [])),
    ])
  }, [client, queryKey, messages])

  useEffect(() => {
    if (!held.length) return
    const next = Math.min(...held.map(one => one.until))
    const timer = setTimeout(
      () =>
        client.setQueryData<Typist[]>(queryKey, all => all?.filter(one => one.until > Date.now())),
      Math.max(0, next - Date.now()) + 1
    )
    return () => clearTimeout(timer)
  }, [client, queryKey, held])

  return held.filter(one => !one.sent)
}

/** Tells the others: `typed` on each change of the text, `stopped` once there is none or it is sent. */
export function useSayTyping(channelId: string, rootId: string | null, on: boolean) {
  const last = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const actions = useMemo(() => {
    const cancel = () => {
      clearTimeout(timer.current)
      timer.current = undefined
    }
    return {
      typed() {
        const since = Date.now() - last.current
        if (!on || timer.current !== undefined || since < TYPING_AGAIN_MS) return
        timer.current = setTimeout(
          () => {
            timer.current = undefined
            last.current = Date.now()
            // Nothing is owed to anyone if this is lost.
            api
              .post(`${channelUrl(channelId)}/typing`, { rootId }, { showErrorToast: false })
              .catch(() => {})
          },
          since < TYPING_SHOWN_MS ? 0 : FIRST_MS
        )
      },
      stopped() {
        cancel()
        last.current = 0
      },
      cancel,
    }
  }, [channelId, rootId, on])
  useEffect(() => actions.cancel, [actions])
  return actions
}
