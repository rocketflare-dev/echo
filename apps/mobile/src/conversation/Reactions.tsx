/** The reactions under a message: a tap adds or takes back one's own, holding one down shows who. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import type { Reaction } from '@rocketflare/shared/reactions/index'
import { reactedBy } from '@rocketflare/shared/reactions/show'
import { Pressable, Text, View } from 'react-native'
import { EmojiGlyph } from '../emoji/OwnPicture'
import { SymbolView } from '../symbol'
import { MENTION } from '../theme'
import { useReactions, useReactor } from './ReactionsProvider'

const WHO = [{ name: 'longpress', label: 'See who reacted' }]
/** A pill of 32 in a target of 44. */
const TARGET = { minWidth: 44, minHeight: 44, justifyContent: 'center' } as const

export function Reactions({
  message,
  canReact,
  onWho,
}: {
  message: Message
  canReact: boolean
  onWho: (message: Message) => void
}) {
  const c = useColors()
  const reactor = useReactor()
  const reactions = useReactions(message)
  if (reactions.length === 0) return null
  const who = () => onWho(message)
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
      {reactions.map(reaction => (
        <Chip
          key={reaction.emoji}
          reaction={reaction}
          // Someone who has not joined can still see who did.
          onPress={canReact ? () => reactor.toggle(message, reaction.emoji) : who}
          onWho={who}
        />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="See who reacted"
        onPress={who}
        style={{ ...TARGET, alignItems: 'center' }}
      >
        <SymbolView name={{ android: 'group', ios: 'person.2' }} size={18} tintColor={c.muted} />
      </Pressable>
    </View>
  )
}

function Chip({
  reaction,
  onPress,
  onWho,
}: {
  reaction: Reaction
  onPress: () => void
  onWho: () => void
}) {
  const c = useColors()
  const { emoji, count, mine } = reaction
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${emoji} ${count}: ${reactedBy(reaction)}`}
      accessibilityState={{ selected: mine }}
      accessibilityActions={WHO}
      onAccessibilityAction={onWho}
      onPress={onPress}
      onLongPress={onWho}
      style={TARGET}
    >
      <View
        style={{
          minHeight: 32,
          paddingHorizontal: 10,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 5,
          borderWidth: 1,
          borderRadius: 16,
          borderColor: mine ? c.brand : c.line,
          backgroundColor: mine ? MENTION.other.backgroundColor : c.background,
        }}
      >
        <EmojiGlyph emoji={emoji} size={15} color={c.text} />
        <Text style={{ fontSize: 14, fontWeight: mine ? '700' : '500', color: c.text }}>
          {count}
        </Text>
      </View>
    </Pressable>
  )
}
