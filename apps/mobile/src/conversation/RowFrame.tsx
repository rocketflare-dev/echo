/** Who and when, and what they wrote beside it: a run of one person's messages shares the first line. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { authorName } from '@rocketflare/shared/messages/words'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { TARGET } from '../theme'
import { Picture } from './Picture'
import { timeOf } from './when'

const GUTTER = 36
const GAP = 10

type By = Partial<Pick<Message, 'echo'>> & Pick<Message, 'author'> & { at: Date }

export function RowFrame({
  author,
  echo,
  at,
  grouped,
  target,
  onLongPress,
  children,
}: By & {
  grouped: boolean
  /** The message a link points at. */
  target?: boolean
  onLongPress?: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      // Each part of the row is its own stop for a screen reader.
      accessible={false}
      onLongPress={onLongPress}
      style={{
        flexDirection: 'row',
        gap: GAP,
        paddingHorizontal: 14,
        paddingTop: grouped ? 2 : 10,
        paddingBottom: 2,
        backgroundColor: target ? TARGET : undefined,
      }}
    >
      <View
        style={{ width: GUTTER, paddingTop: 3 }}
        importantForAccessibility="no-hide-descendants"
      >
        {grouped ? null : <Picture author={author} echo={echo} size={GUTTER} />}
      </View>
      <View style={{ flex: 1 }}>
        {grouped ? null : <Name author={author} echo={echo} at={at} />}
        {children}
      </View>
    </Pressable>
  )
}

/** Said with the text, so a screen reader does not stop here as well. */
function Name({ author, echo, at }: By) {
  const c = useColors()
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}
    >
      <Text
        numberOfLines={1}
        style={{ flexShrink: 1, fontSize: 16, fontWeight: '700', color: c.text }}
      >
        {authorName({ author, echo })}
      </Text>
      {echo ? (
        <Text
          style={{
            paddingHorizontal: 5,
            borderWidth: 1,
            borderRadius: 4,
            borderColor: c.line,
            fontSize: 12,
            fontWeight: '500',
            color: c.muted,
          }}
        >
          Assistant
        </Text>
      ) : null}
      <Text style={{ fontSize: 13, color: c.muted }}>{timeOf(at)}</Text>
    </View>
  )
}
