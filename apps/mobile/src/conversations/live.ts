/**
 * What this app takes from a live event by itself, with no request. An event it cannot read is not taken, so
 * what it is about is asked for again: a newer server says more in one than this app knows. Pure.
 */

import type { Spent } from '@rocketflare/shared/at-echo/index'
import { withArrived, withRead } from '@rocketflare/shared/channels/unread'
import { type EchoStep, echoStepsHintSchema } from '@rocketflare/shared/echo-steps/index'
import { noteThreadRead, type QueryCache } from '@rocketflare/shared/messaging/cache'
import {
  channelHintSchema,
  MESSAGING_CHANGED_ENTITY,
  MESSAGING_CHANNELS_ENTITY,
  MESSAGING_ECHO_STEPS_ENTITY,
  MESSAGING_THREADS_ENTITY,
  MESSAGING_TYPING_ENTITY,
  threadReadHintSchema,
} from '@rocketflare/shared/messaging/index'
import { takeChanged, takeMessage } from '@rocketflare/shared/messaging/live'
import {
  channelKeys,
  echoStepKeys,
  presenceKeys,
  typingKeys,
} from '@rocketflare/shared/messaging/query-keys'
import { type HeldPresence, withPerson } from '@rocketflare/shared/presence/held'
import { MESSAGING_PRESENCE_ENTITY } from '@rocketflare/shared/presence/index'
import { typingHintSchema } from '@rocketflare/shared/typing/index'
import { heardTyping, type Typist } from '@rocketflare/shared/typing/typists'
import { z } from 'zod'
import { personPresenceReader, type ReadMessage, readMessage } from '../server/read'
import { changeChannel } from './list'

/** The kit's `RealtimeEvent`, by shape. */
export interface LiveEvent {
  type: string
  payload?: unknown
}

const { arrived, read } = channelHintSchema.shape
/** The numbers count whoever wrote it, and whatever this app makes of the message with them. */
const hintSchema = z.object({
  arrived: arrived
    .unwrap()
    .extend({ authorId: z.uuid().nullable().catch(null), message: z.unknown().optional() })
    .optional()
    .catch(undefined),
  read: read.catch(undefined),
})

function takeChannel(payload: unknown, queries: QueryCache, me: string): boolean {
  const { arrived, read } = hintSchema.safeParse(payload).data ?? {}
  const id = (arrived ?? read)?.channelId
  if (!id) return false
  // An answer on its way may be from before this, and would write over it.
  if (queries.isFetching({ queryKey: channelKeys.all })) return false
  return changeChannel(queries, id, channel => {
    const next = read ? withRead(channel, read.seq) : channel
    return arrived ? withArrived(next, arrived.seq, arrived.authorId === me) : next
  })
}

/** This person has read a thread on another device. There is nothing to ask for. */
function takeThreadRead(payload: unknown, queries: QueryCache): boolean {
  const hint = threadReadHintSchema.safeParse(payload).data
  if (hint) noteThreadRead(queries, hint)
  return hint !== undefined
}

/** Typing is never asked for, so every such event is taken. */
function takeTyping(payload: unknown, queries: QueryCache, me: string): boolean {
  const hint = typingHintSchema.safeParse(payload).data
  if (hint && hint.person.id !== me)
    queries.setQueryData<Typist[]>(typingKeys.in(hint.channelId, hint.rootId), held =>
      heardTyping(held, hint.person, Date.now())
    )
  return true
}

/** Echo's steps are never asked for either. */
function takeSteps(payload: unknown, queries: QueryCache): boolean {
  const hint = echoStepsHintSchema.safeParse(payload).data
  if (hint) {
    queries.setQueryData<EchoStep[]>(echoStepKeys.of(hint.messageId), hint.steps)
    if (hint.spent)
      queries.setQueryData<Spent | null>(echoStepKeys.spent(hint.messageId), hint.spent)
  }
  return true
}

/** `false`: this person's own, changed on another device, or one this app cannot take in. */
function takePresence(payload: unknown, queries: QueryCache): boolean {
  const person = z.object({ person: personPresenceReader }).safeParse(payload).data?.person
  if (!person || queries.isFetching({ queryKey: presenceKeys.all })) return false
  queries.setQueryData<HeldPresence>(presenceKeys.list(), held => held && withPerson(held, person))
  return true
}

/** `true`: there is nothing left to ask for. */
export function takeEvent(event: LiveEvent, queries: QueryCache, me: string): boolean {
  if (event.type !== 'entity.changed') return false
  const { payload } = event
  const entity = (payload as { entity?: unknown } | undefined)?.entity
  if (entity === MESSAGING_CHANNELS_ENTITY) {
    const message = hintSchema.safeParse(payload).data?.arrived?.message
    // One this app cannot show whole is left for the conversation to ask for, as every other change is.
    const whole = message !== undefined && readMessage(message)
    if (whole && !whole.newer) takeMessage(event, { queryClient: queries })
    return takeChannel(payload, queries, me)
  }
  if (entity === MESSAGING_CHANGED_ENTITY)
    // One it read only in part is saved as it was sent, so it is asked for again.
    return takeChanged(
      event,
      { queryClient: queries, userId: me },
      message => (message as ReadMessage).raw === undefined
    )
  if (entity === MESSAGING_PRESENCE_ENTITY) return takePresence(payload, queries)
  if (entity === MESSAGING_THREADS_ENTITY) return takeThreadRead(payload, queries)
  if (entity === MESSAGING_TYPING_ENTITY) return takeTyping(payload, queries, me)
  if (entity === MESSAGING_ECHO_STEPS_ENTITY) return takeSteps(payload, queries)
  return takeMessage(event, { queryClient: queries })
}
