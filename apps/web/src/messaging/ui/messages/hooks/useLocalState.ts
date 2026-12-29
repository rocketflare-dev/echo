/**
 * What this tab alone knows about a channel, and about each thread: unsent messages, the draft, the
 * message a question to Echo is about and whom the last one did not reach. It lives in the query
 * cache, so it outlasts a move to another channel and is dropped with the session.
 */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import type { About } from '@rocketflare/shared/ask-about/index'
import {
  DIRECT_MESSAGE_CLOSED,
  DIRECT_MESSAGE_CLOSED_WORDS,
} from '@rocketflare/shared/blocking/index'
import { COMMUNITY_FILES_NOT_ALLOWED } from '@rocketflare/shared/community/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { type Message, sentMessageSchema } from '@rocketflare/shared/messages/index'
import {
  createLines,
  marked,
  stillUnsent,
  type Unsent as UnsentMessage,
} from '@rocketflare/shared/messages/outbox'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { type Draft, EMPTY_DRAFT } from '../../editor/body'
import { channelKeys, messageKeys } from '../../query-keys'
import { foldMessages } from '../cache'
import { channelUrl } from './useMessages'

export interface Unsent extends UnsentMessage {
  /** Refused because the direct message is closed (`@rocketflare/shared/blocking`). */
  closed?: boolean
  /** The message it asks Echo about, sent again by a retry. */
  about?: About
  /** Told the message as the server saved it, after a retry too. */
  onSaved?: (message: Message) => void
}

const NOTHING_UNSENT: Unsent[] = []
const NOBODY: Named[] = []
type Kind = 'outbox' | 'draft' | 'outsiders' | 'about'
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

/** `asked`: the button was just pressed, and the box has yet to be made ready. */
export interface Asking {
  about: About
  asked: boolean
}

const NOT_ASKING = null as Asking | null

/** The message the question being written in this thread is about. Another replaces it. */
export function askAbout(client: QueryClient, channelId: string, rootId: string, about: About) {
  client.setQueryData<Asking>(keptKey('about', channelId, rootId), { about, asked: true })
}

export function useAsking(channelId: string, rootId: string | null) {
  const client = useQueryClient()
  const asking = useKept(keptKey('about', channelId, rootId), NOT_ASKING)
  const set = useCallback(
    (next: Asking | null) => client.setQueryData(keptKey('about', channelId, rootId), next),
    [client, channelId, rootId]
  )
  /** As the cache has it now: a render can be a tick behind. */
  const current = useCallback(
    () => client.getQueryData<Asking | null>(keptKey('about', channelId, rootId))?.about,
    [client, channelId, rootId]
  )
  return { asking, set, current }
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
const sending = new WeakMap<QueryClient, ReturnType<typeof createLines>>()

function deliver(
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  unsent: Unsent
): Promise<void> {
  const inLine = sending.get(client) ?? createLines()
  sending.set(client, inLine)
  return inLine(`${channelId}/${rootId ?? ''}`, () => post(client, channelId, rootId, unsent))
}

/** Never rejects. Not tied to a component: the answer lands even after the reader has moved on. */
async function post(client: QueryClient, channelId: string, rootId: string | null, unsent: Unsent) {
  const { clientId, body, about } = unsent
  const fileIds = unsent.files?.map(file => file.id)
  const mark = (failed: boolean, reason?: string, closed = false) =>
    update(client, channelId, rootId, all => marked(all, clientId, { failed, reason, closed }))
  mark(false)
  try {
    const message = await api.post(
      `${channelUrl(channelId)}/messages`,
      {
        clientId,
        body,
        ...(rootId && { rootId }),
        ...(about && { aboutId: about.id }),
        timeZone: new Intl.DateTimeFormat().resolvedOptions().timeZone,
        ...(fileIds?.length ? { fileIds } : {}),
      },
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
    }
  } catch (error) {
    const explained =
      error instanceof ApiError &&
      (error.code === 'channel_mention_limited' ||
        error.code === 'about_not_in_thread' ||
        error.code === COMMUNITY_FILES_NOT_ALLOWED ||
        // Sent too fast.
        error.status === 429)
    const closed = error instanceof ApiError && error.code === DIRECT_MESSAGE_CLOSED
    if (closed) mark(true, DIRECT_MESSAGE_CLOSED_WORDS, true)
    else mark(true, explained ? error.message : undefined)
    // Ask Echo was switched off while this was open: its conversation is not there any more.
    if (error instanceof ApiError && error.code === 'domain_unavailable')
      client.setQueryData(channelKeys.detail(channelId), null)
  }
}

export function useOutbox(channelId: string, rootId: string | null) {
  const client = useQueryClient()
  const unsent = useKept(keptKey('outbox', channelId, rootId), NOTHING_UNSENT)

  const send = useCallback(
    (
      body: string,
      mentions: Named[],
      files: MessageFile[] = [],
      onSaved?: Unsent['onSaved'],
      about?: About
    ) => {
      const one = {
        files,
        about,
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
      update(client, channelId, rootId, all => stillUnsent(all, clientIds)),
    [client, channelId, rootId]
  )
  return { unsent, send, retry, forget }
}
