/** Said to a screen reader, while this screen is the one in front. */
import type { Message } from '@rocketflare/shared/messages/index'
import { saysArrived, saysLinked } from '@rocketflare/shared/messages/words'
import type { Arrived } from '@rocketflare/shared/messaging/live'
import { useEffect, useRef } from 'react'
import { AccessibilityInfo } from 'react-native'
import { atWork, saysAnswered } from './answered'
import { aloud } from './spoken'

const say = (words: string) => AccessibilityInfo.announceForAccessibility(words)

export function useAloud({
  front,
  me,
  arrived,
  messages,
  pointed,
  isCovered,
}: {
  front: boolean
  me: string
  arrived: Arrived
  messages: readonly Message[]
  /** The message a link points at, while it is marked. */
  pointed: Message | undefined
  /** From someone the reader has blocked: not said either. */
  isCovered: (message: Message) => boolean
}) {
  const said = aloud(
    saysArrived(arrived.messages.filter(m => m.author?.id !== me && !isCovered(m)))
  )
  useEffect(() => {
    if (front && said && arrived.seq) say(said)
  }, [front, said, arrived.seq])

  const linked = pointed && !isCovered(pointed) ? aloud(saysLinked(pointed)) : ''
  useEffect(() => {
    if (front && linked) say(linked)
  }, [front, linked])

  const working = useRef(atWork(messages))
  useEffect(() => {
    const answered = saysAnswered(working.current, messages)
    working.current = atWork(messages)
    if (front && answered) say(answered)
  }, [front, messages])
}
