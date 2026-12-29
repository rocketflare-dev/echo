/** One of the workspace's own emoji, in a line of text or by itself. Its name stands in for a picture that does not come. */
import { emojiToken } from '@rocketflare/shared/custom-emoji/index'
import { Image, Text } from 'react-native'
import { useShown } from '../files/useShown'
import type { OwnEmoji } from '../server/read'
import { routes, to } from '../server/routes'
import { useOwnEmoji } from './OwnEmojiProvider'
import { ownIn } from './own'

export function OwnPicture({
  emoji,
  size,
  inText = false,
}: {
  emoji: OwnEmoji
  size: number
  /** Android stands a picture on the line of the letters: it is let down to where a standard emoji is. */
  inText?: boolean
}) {
  const { uri, failure, onBroken } = useShown(to(routes.emojiPicture, { id: emoji.id }), emoji.name)
  if (failure) return <Text>{emojiToken(emoji.name)}</Text>
  return (
    <Image
      accessible={false}
      source={uri ? { uri } : undefined}
      fadeDuration={0}
      resizeMode="contain"
      onError={onBroken}
      style={{
        width: size,
        height: size,
        ...(inText && { transform: [{ translateY: size / 5 }] }),
      }}
    />
  )
}

/** A reaction: the workspace's own as its picture, any other as the letters it is. */
export function EmojiGlyph({ emoji, size, color }: { emoji: string; size: number; color: string }) {
  const own = ownIn(emoji, useOwnEmoji().find)
  if (own) return <OwnPicture emoji={own} size={Math.round(size * 1.3)} />
  return <Text style={{ fontSize: size, color }}>{emoji}</Text>
}
