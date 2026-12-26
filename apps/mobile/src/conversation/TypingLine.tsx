import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { typingText } from '@rocketflare/shared/typing/typists'
import { Text } from 'react-native'
import type { Place } from './outbox'
import { useTypists } from './useTyping'

/** Its room is always there, so the messages do not move as people start and stop. */
export function TypingLine({ place, messages }: { place: Place; messages: readonly Message[] }) {
  const c = useColors()
  const typists = useTypists(place, messages)
  return (
    <Text
      numberOfLines={1}
      style={{ minHeight: 20, paddingHorizontal: 16, fontSize: 13, lineHeight: 20, color: c.muted }}
    >
      {typingText(typists.map(one => one.name))}
    </Text>
  )
}
