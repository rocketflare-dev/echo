/**
 * A new message that comes with its nudge (`ChannelHint`), so the people reading a channel do not each ask for
 * it. Anything out of step, such as an app that missed the one before, is asked for as every other change is.
 */

import type { Message } from '../messages/index'
import { type MessageWindow, messagesOf } from '../messages/window'
import { foldMessages, heldRev, heldThreads, type QueryCache, raiseHeld } from './cache'
import {
  changesHintSchema,
  channelHintSchema,
  MESSAGING_CHANNELS_ENTITY,
  messagingChangesEntity,
} from './index'
import { messageKeys } from './query-keys'

/** The lists on screen, by the id of their channel or thread, and whether each one's reader is at its bottom. */
export const openLists = new Map<string, { readonly current: boolean }>()

export interface Arrived {
  messages: Message[]
  seq: number
}
export const NOTHING: Arrived = { messages: [], seq: 0 }
export const arrivedKey = (channelId: string, rootId: string | null) =>
  [...messageKeys.pages(channelId), 'arrived', rootId ?? 'channel'] as const

/** Note what these changes brought that the reader of one list had not seen. */
export function noteArrived(
  client: QueryCache,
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

/** Only an open channel takes a message in: a closed one asks when it is opened. */
const openRev = (client: QueryCache, channelId: string) =>
  openLists.has(channelId) ? heldRev(client, channelId) : null

function takeIn(client: QueryCache, message: Message) {
  const { channelId, rev } = message
  const before = rev - 1
  if (openRev(client, channelId) !== before) return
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
  raiseHeld(client, channelId, heldThreads(client, channelId), before, rev)
  noteArrived(client, channelId, null, held, [message])
}

/** The channel this event says its reader may not open any more. */
export function removedFrom(event: { type: string; payload?: unknown }): string | null {
  if (event.type !== 'entity.changed') return null
  const { payload } = event
  if ((payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_CHANNELS_ENTITY)
    return null
  const { removed } = channelHintSchema.shape
  return removed.safeParse((payload as { removed?: unknown }).removed).data?.channelId ?? null
}

const CHANGES = messagingChangesEntity('')

/** `true`: a change this app has already, so it need not ask. */
export function takeMessage(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryCache }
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
  return rev !== undefined && (openRev(queryClient, entity.slice(CHANGES.length)) ?? 0) >= rev
}
