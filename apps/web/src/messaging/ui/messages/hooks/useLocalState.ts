/**
 * What this tab alone knows about a channel: unsent messages and the draft. It lives in the query
 * cache, so it outlasts a move to another channel and is dropped with the session.
 */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { messageSchema } from '@rocketflare/shared/messages/index'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { messageKeys } from '../../query-keys'
import { type MessageWindow, mergeMessages } from '../window'
import { channelUrl } from './useMessages'

export interface Unsent {
  clientId: string
  body: string
  createdAt: Date
  failed: boolean
}

const NOTHING_UNSENT: Unsent[] = []
const outboxKey = (channelId: string) => [MESSAGING_MESSAGES_ENTITY, 'outbox', channelId] as const
const draftKey = (channelId: string) => [MESSAGING_MESSAGES_ENTITY, 'draft', channelId] as const

function useKept<T>(key: readonly unknown[], empty: T): T {
  const client = useQueryClient()
  return useQuery({
    queryKey: key,
    queryFn: () => client.getQueryData<T>(key) ?? empty,
    initialData: empty,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    refetchOnMount: false,
    refetchOnReconnect: false,
  }).data as T
}

/**
 * The box holds its own text, so typing never waits on the cache (which tells its readers a tick
 * late); each change is copied there for the next time the channel is opened.
 */
export function useDraftText(channelId: string) {
  const client = useQueryClient()
  const kept = useKept(draftKey(channelId), '')
  const [draft, setDraft] = useState(kept)
  const change = useCallback(
    (text: string) => {
      setDraft(text)
      client.setQueryData(draftKey(channelId), text)
    },
    [client, channelId]
  )
  return [draft, change] as const
}

const update = (client: QueryClient, channelId: string, change: (all: Unsent[]) => Unsent[]) =>
  client.setQueryData<Unsent[]>(outboxKey(channelId), all => change(all ?? NOTHING_UNSENT))

/** The send each channel is on. One at a time, so messages arrive in the order they were written. */
const sending = new WeakMap<QueryClient, Map<string, Promise<void>>>()

function deliver(client: QueryClient, channelId: string, unsent: Unsent): Promise<void> {
  const byChannel = sending.get(client) ?? new Map<string, Promise<void>>()
  sending.set(client, byChannel)
  const turn = (byChannel.get(channelId) ?? Promise.resolve()).then(() =>
    post(client, channelId, unsent)
  )
  byChannel.set(channelId, turn)
  return turn
}

/** Never rejects. Not tied to a component: the answer lands even after the reader has moved on. */
async function post(client: QueryClient, channelId: string, unsent: Unsent) {
  const { clientId, body } = unsent
  const mark = (failed: boolean) =>
    update(client, channelId, all =>
      all.map(one => (one.clientId === clientId ? { ...one, failed } : one))
    )
  mark(false)
  try {
    const message = await api.post(
      `${channelUrl(channelId)}/messages`,
      { clientId, body },
      // It is marked "Not sent" where it stands.
      { schema: messageSchema, showErrorToast: false }
    )
    client.setQueryData<MessageWindow>(
      messageKeys.pages(channelId),
      data => data && mergeMessages(data, [message], { atBottom: true })
    )
    update(client, channelId, all => all.filter(one => one.clientId !== clientId))
  } catch {
    mark(true)
  }
}

export function useOutbox(channelId: string) {
  const client = useQueryClient()
  const unsent = useKept(outboxKey(channelId), NOTHING_UNSENT)

  const send = useCallback(
    (body: string) => {
      const one = { clientId: crypto.randomUUID(), body, createdAt: new Date(), failed: false }
      update(client, channelId, all => [...all, one])
      void deliver(client, channelId, one)
    },
    [client, channelId]
  )
  /** The same `clientId`: a first try that did save is answered with that message. */
  const retry = useCallback(
    (one: Unsent) => void deliver(client, channelId, one),
    [client, channelId]
  )
  const forget = useCallback(
    (clientIds: ReadonlySet<string>) =>
      update(client, channelId, all => all.filter(one => !clientIds.has(one.clientId))),
    [client, channelId]
  )
  return { unsent, send, retry, forget }
}
