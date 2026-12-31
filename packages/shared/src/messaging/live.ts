/**
 * A new message that comes with its nudge (`ChannelHint`), so the people reading a channel do not each ask for
 * it. Anything out of step, such as an app that missed the one before, is asked for as every other change is.
 */

import type { Message } from '../messages/index'
import { type MessageWindow, messagesOf } from '../messages/window'
import {
  foldMessages,
  heldRev,
  heldThreads,
  patchMessage,
  type QueryCache,
  raiseHeld,
} from './cache'
import {
  type ChangedHint,
  changedHintSchema,
  changesHintSchema,
  channelHintSchema,
  MESSAGING_CHANGED_ENTITY,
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

/** What is held of an open channel, when the change of this `rev` is the very next one for it. */
function heldBefore(client: QueryCache, channelId: string, rev: number) {
  if (openRev(client, channelId) !== rev - 1) return
  // An answer on its way may be from before this change, and would write over it.
  if (client.isFetching({ queryKey: messageKeys.pages(channelId) })) return
  if (client.isFetching({ queryKey: messageKeys.changes(channelId) })) return
  return client.getQueryData<MessageWindow>(messageKeys.pages(channelId))
}

function takeIn(client: QueryCache, message: Message) {
  const { channelId, rev } = message
  const held = heldBefore(client, channelId, rev)
  if (!held) return
  foldMessages(
    client,
    channelId,
    [message],
    root => openLists.get(root ?? channelId)?.current ?? true
  )
  raiseHeld(client, channelId, heldThreads(client, channelId), rev - 1, rev)
  noteArrived(client, channelId, null, held, [message])
}

/** The message after this change, as `me` sees it. */
function withChange(message: Message, { rev, change }: ChangedHint, me: string): Message {
  if ('edit' in change) return { ...message, ...change.edit, card: change.edit.card, rev }
  const { by, emoji, on, all } = change.reacted
  const mine = (one: string) =>
    by === me && one === emoji
      ? on
      : (message.reactions.find(held => held.emoji === one)?.mine ?? false)
  return { ...message, rev, reactions: all.map(one => ({ ...one, mine: mine(one.emoji) })) }
}

/**
 * An edit or a reaction. Always `true`: nothing is read by this name, and the nudge after it has whoever did not
 * take it ask. `whole`: whether the app read all of a message, for one that may be older than its server.
 */
export function takeChanged(
  event: { type: string; payload?: unknown },
  { queryClient, userId }: { queryClient: QueryCache; userId: string },
  whole: (message: Message) => boolean = () => true
): boolean {
  if (event.type !== 'entity.changed') return false
  const { payload } = event
  if ((payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_CHANGED_ENTITY)
    return false
  const hint = changedHintSchema.safeParse(payload).data
  if (!hint) return true
  const { channelId, messageId, rev } = hint
  const held = heldBefore(queryClient, channelId, rev)
  if (!held) return true
  const threads = heldThreads(queryClient, channelId)
  const copies = [held, ...threads.map(thread => thread.data)]
    .flatMap(messagesOf)
    .concat(threads.flatMap(thread => thread.data.pages.map(page => page.root)))
    .filter(message => message.id === messageId)
  if (!copies.every(whole)) return true
  patchMessage(queryClient, channelId, messageId, message => withChange(message, hint, userId))
  raiseHeld(queryClient, channelId, threads, rev - 1, rev)
  return true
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
