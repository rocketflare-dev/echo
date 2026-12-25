/**
 * What this tab alone knows about a channel, and about each thread: unsent messages, the draft and
 * whom the last one did not reach. It lives in the query
 * cache, so it outlasts a move to another channel and is dropped with the session.
 */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { type Message, sentMessageSchema } from '@rocketflare/shared/messages/index'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { type Draft, EMPTY_DRAFT, type Named } from '../../mentions/draft'
import { channelKeys, messageKeys, threadKeys } from '../../query-keys'
import { foldMessages } from '../cache'
import { channelUrl } from './useMessages'

export interface Unsent {
  clientId: string
  /** As it is sent, mentions as tokens. */
  body: string
  /** The names to show them by meanwhile. */
  mentions: Named[]
  /** Already uploaded; a retry names the same ones. */
  files?: MessageFile[]
  createdAt: Date
  failed: boolean
  /** Why it was refused, when the server has something the sender can act on. */
  reason?: string
  /** Told the message as the server saved it, after a retry too. */
  onSaved?: (message: Message) => void
}

const NOTHING_UNSENT: Unsent[] = []
const NOBODY: Named[] = []
type Kind = 'outbox' | 'draft' | 'outsiders'
const keptKey = (kind: Kind, channelId: string, rootId: string | null) =>
  [MESSAGING_MESSAGES_ENTITY, kind, channelId, rootId ?? 'channel'] as const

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
export function useDraft(channelId: string, rootId: string | null) {
  const client = useQueryClient()
  const kept = useKept(keptKey('draft', channelId, rootId), EMPTY_DRAFT)
  const [draft, setDraft] = useState(kept)
  const change = useCallback(
    (next: Draft) => {
      setDraft(next)
      client.setQueryData(keptKey('draft', channelId, rootId), next)
    },
    [client, channelId, rootId]
  )
  return [draft, change] as const
}

/** Whom the last message here mentioned who is not in the channel. */
export function useOutsiders(channelId: string, rootId: string | null) {
  const client = useQueryClient()
  const people = useKept(keptKey('outsiders', channelId, rootId), NOBODY)
  const clear = useCallback(
    () => client.setQueryData(keptKey('outsiders', channelId, rootId), NOBODY),
    [client, channelId, rootId]
  )
  return { people, clear }
}

export function keepOutsiders(
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  people: Named[]
) {
  if (people.length) client.setQueryData(keptKey('outsiders', channelId, rootId), people)
}

const update = (
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  change: (all: Unsent[]) => Unsent[]
) =>
  client.setQueryData<Unsent[]>(keptKey('outbox', channelId, rootId), all =>
    change(all ?? NOTHING_UNSENT)
  )

/** The send each channel and thread is on. One at a time, so messages arrive in written order. */
const sending = new WeakMap<QueryClient, Map<string, Promise<void>>>()

function deliver(
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  unsent: Unsent
): Promise<void> {
  const queues = sending.get(client) ?? new Map<string, Promise<void>>()
  sending.set(client, queues)
  const queue = `${channelId}/${rootId ?? ''}`
  const turn = (queues.get(queue) ?? Promise.resolve()).then(() =>
    post(client, channelId, rootId, unsent)
  )
  queues.set(queue, turn)
  return turn
}

/** Never rejects. Not tied to a component: the answer lands even after the reader has moved on. */
async function post(client: QueryClient, channelId: string, rootId: string | null, unsent: Unsent) {
  const { clientId, body } = unsent
  const fileIds = unsent.files?.map(file => file.id)
  const mark = (failed: boolean, reason?: string) =>
    update(client, channelId, rootId, all =>
      all.map(one => (one.clientId === clientId ? { ...one, failed, reason } : one))
    )
  mark(false)
  try {
    const message = await api.post(
      `${channelUrl(channelId)}/messages`,
      { clientId, body, ...(rootId && { rootId }), ...(fileIds?.length ? { fileIds } : {}) },
      // It is marked "Not sent" where it stands.
      { schema: sentMessageSchema, showErrorToast: false }
    )
    foldMessages(client, channelId, [message], () => true)
    keepOutsiders(client, channelId, rootId, message.notInChannel)
    update(client, channelId, rootId, all => all.filter(one => one.clientId !== clientId))
    unsent.onSaved?.(message)
    if (rootId) {
      // The original's count of replies comes with the changes.
      void client.invalidateQueries({ queryKey: messageKeys.changes(channelId) })
      void client.invalidateQueries({ queryKey: threadKeys.all })
    }
  } catch (error) {
    const limited = error instanceof ApiError && error.code === 'channel_mention_limited'
    mark(true, limited ? error.message : undefined)
    // Ask Echo was switched off while this was open: its conversation is not there any more.
    if (error instanceof ApiError && error.code === 'domain_unavailable')
      client.setQueryData(channelKeys.detail(channelId), null)
  }
}

export function useOutbox(channelId: string, rootId: string | null) {
  const client = useQueryClient()
  const unsent = useKept(keptKey('outbox', channelId, rootId), NOTHING_UNSENT)

  const send = useCallback(
    (body: string, mentions: Named[], files: MessageFile[] = [], onSaved?: Unsent['onSaved']) => {
      const one = {
        files,
        onSaved,
        clientId: crypto.randomUUID(),
        body,
        mentions,
        createdAt: new Date(),
        failed: false,
      }
      update(client, channelId, rootId, all => [...all, one])
      void deliver(client, channelId, rootId, one)
    },
    [client, channelId, rootId]
  )
  /** The same `clientId`: a first try that did save is answered with that message. */
  const retry = useCallback(
    (one: Unsent) => void deliver(client, channelId, rootId, one),
    [client, channelId, rootId]
  )
  const forget = useCallback(
    (clientIds: ReadonlySet<string>) =>
      update(client, channelId, rootId, all => all.filter(one => !clientIds.has(one.clientId))),
    [client, channelId, rootId]
  )
  return { unsent, send, retry, forget }
}
