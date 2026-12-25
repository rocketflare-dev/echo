/**
 * A new message that comes with its nudge (`ChannelHint`), so the people reading a channel do not each ask for
 * it. Anything out of step, such as a tab that missed the one before, is asked for as every other change is.
 */
import type { Message } from '@rocketflare/shared/messages/index'
import {
  changesHintSchema,
  channelHintSchema,
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
} from '@rocketflare/shared/messaging/index'
import type { QueryClient } from '@tanstack/react-query'
import type { RefObject } from 'react'
import { messageKeys } from '../query-keys'
import { foldMessages, heldThreads, type ThreadWindow } from './cache'
import { type MessageWindow, messagesOf, raiseRev, revOf } from './window'

/** The lists on screen, by the id of their channel or thread, and whether each one's reader is at its bottom. */
export const openLists = new Map<string, RefObject<boolean>>()

export interface Arrived {
  messages: Message[]
  seq: number
}
export const NOTHING: Arrived = { messages: [], seq: 0 }
export const arrivedKey = (channelId: string, rootId: string | null) =>
  [...messageKeys.pages(channelId), 'arrived', rootId ?? 'channel'] as const

/** Note what these changes brought that the reader of one list had not seen. */
export function noteArrived(
  client: QueryClient,
  channelId: string,
  rootId: string | null,
  held: MessageWindow,
  fresh: Message[]
) {
  const key = arrivedKey(channelId, rootId)
  const before = client.getQueryData<Arrived>(key) ?? NOTHING
  const known = Math.max(before.seq, messagesOf(held).at(-1)?.seq ?? 0)
  const messages = fresh.filter(m => m.rootId === rootId && m.seq > known && !m.deletedAt)
  if (messages.length)
    client.setQueryData<Arrived>(key, { messages, seq: Math.max(...messages.map(m => m.seq)) })
}

/** The `rev` up to which an open channel, with its loaded threads, has everything. */
function heldRev(client: QueryClient, channelId: string): number | null {
  const held = client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
  if (!held || !openLists.has(channelId)) return null
  return Math.min(revOf(held), ...heldThreads(client, channelId).map(t => revOf(t.data)))
}

function takeIn(client: QueryClient, message: Message) {
  const { channelId, rev } = message
  const before = rev - 1
  if (heldRev(client, channelId) !== before) return
  // An answer on its way may be from before this message, and would write over it.
  if (client.isFetching({ queryKey: messageKeys.pages(channelId) })) return
  if (client.isFetching({ queryKey: messageKeys.changes(channelId) })) return
  const held = client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
  if (!held) return
  foldMessages(
    client,
    channelId,
    [message],
    root => openLists.get(root ?? channelId)?.current ?? true
  )
  client.setQueryData<MessageWindow>(
    messageKeys.pages(channelId),
    data => data && raiseRev(data, before, rev)
  )
  for (const { key } of heldThreads(client, channelId))
    client.setQueryData<ThreadWindow>(key, data => data && raiseRev(data, before, rev))
  noteArrived(client, channelId, null, held, [message])
}

const CHANGES = messagingChangesEntity('')

/** `true`: a change this tab has already, so it need not ask. */
export function takeMessage(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryClient }
): boolean {
  if (event.type !== 'entity.changed') return false
  const entity = (event.payload as { entity?: unknown } | undefined)?.entity
  if (entity === MESSAGING_CHANNELS_ENTITY) {
    const message = channelHintSchema.safeParse(event.payload).data?.arrived?.message
    if (message) takeIn(queryClient, message)
    // The channel list has its own part to take from it.
    return false
  }
  if (typeof entity !== 'string' || !entity.startsWith(CHANGES)) return false
  const rev = changesHintSchema.safeParse(event.payload).data?.rev
  return rev !== undefined && (heldRev(queryClient, entity.slice(CHANGES.length)) ?? 0) >= rev
}
