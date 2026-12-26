/** The emoji used most, in one row, and the way to all of them. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { QUICK_EMOJI } from '@rocketflare/shared/reactions/common'
import { Pressable, Text, View } from 'react-native'
import { SymbolView } from '../symbol'
import { MENTION } from '../theme'
import { useReactions } from './ReactionsProvider'

const ROUND = {
  width: 46,
  height: 46,
  borderRadius: 23,
  alignItems: 'center',
  justifyContent: 'center',
} as const

export function QuickEmoji({
  message,
  onToggle,
  onMore,
}: {
  message: Message
  onToggle: (emoji: string) => void
  onMore: () => void
}) {
  const c = useColors()
  const reactions = useReactions(message)
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingHorizontal: 14,
        paddingVertical: 8,
      }}
    >
      {QUICK_EMOJI.map(emoji => {
        const mine = reactions.some(one => one.emoji === emoji && one.mine)
        return (
          <Pressable
            key={emoji}
            accessibilityRole="button"
            accessibilityLabel={`React with ${emoji}`}
            accessibilityState={{ selected: mine }}
            onPress={() => onToggle(emoji)}
            style={{
              ...ROUND,
              borderWidth: 1,
              borderColor: mine ? c.brand : 'transparent',
              backgroundColor: mine ? MENTION.other.backgroundColor : c.background,
            }}
          >
            <Text style={{ fontSize: 23 }}>{emoji}</Text>
          </Pressable>
        )
      })}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="More emoji"
        onPress={onMore}
        style={{ ...ROUND, backgroundColor: c.background }}
      >
        <SymbolView
          name={{ android: 'add_reaction', ios: 'face.smiling' }}
          size={23}
          tintColor={c.muted}
        />
      </Pressable>
    </View>
  )
}
