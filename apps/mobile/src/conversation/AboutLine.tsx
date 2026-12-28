/** Above a question to Echo: the message it is about, and the way there. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import { aboutWords } from '@rocketflare/shared/messages/words'
import { Pressable, Text } from 'react-native'
import { LINK } from '../theme'

export function AboutLine({
  about,
  covered,
  onPress,
}: {
  about: About
  /** That message is from someone the reader has blocked. */
  covered?: boolean
  onPress?: (about: About) => void
}) {
  const c = useColors()
  const opens = onPress && !about.deleted
  const words = (
    <Text numberOfLines={1} style={{ fontSize: 14, color: opens ? LINK : c.muted }}>
      {covered ? 'Asking about a message from someone you blocked' : aboutWords(about)}
    </Text>
  )
  if (!opens) return words
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={{ top: 10, bottom: 4 }}
      onPress={() => onPress(about)}
      style={{ minHeight: 28, justifyContent: 'center' }}
    >
      {words}
    </Pressable>
  )
}
