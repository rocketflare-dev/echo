/** The reader's own that the server has not saved, without those already among the messages. */
import type { Message } from '@rocketflare/shared/messages/index'
import { stillUnsent } from '@rocketflare/shared/messages/outbox'
import { savedClientIds } from '@rocketflare/shared/messages/window'
import { useEffect, useMemo } from 'react'
import { useOutbox } from './OutboxProvider'
import type { Place } from './outbox'

export function useWaiting(
  place: Place,
  messages: readonly Message[],
  me: string,
  onSaved: (message: Message) => void
) {
  const { unsent, send, retry, stop, forget } = useOutbox(place, onSaved)
  const savedIds = useMemo(() => savedClientIds(messages, me), [messages, me])
  const waiting = useMemo(() => stillUnsent(unsent, savedIds), [unsent, savedIds])
  useEffect(() => {
    if (waiting.length < unsent.length) forget(savedIds)
  }, [waiting, unsent, savedIds, forget])
  return { waiting, send, retry, stop, forget }
}
