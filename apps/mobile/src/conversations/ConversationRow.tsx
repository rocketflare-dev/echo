import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelTitle } from '@rocketflare/shared/channels/names'
import { router } from 'expo-router'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { SymbolView } from '../symbol'
import { Avatar } from './Avatar'

/** A line of Home's list, or of the DMs when `large`. */
export function ListRow({
  icon,
  label,
  said = label,
  strong,
  quiet,
  large,
  onPress,
  children,
}: {
  icon: ReactNode
  label: string
  /** What a screen reader says. */
  said?: string
  strong?: boolean
  quiet?: boolean
  large?: boolean
  onPress: () => void
  children?: ReactNode
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{
        minHeight: large ? 64 : 46,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingHorizontal: 20,
      }}
    >
      <View style={{ width: large ? 40 : 24, alignItems: 'center' }}>{icon}</View>
      <Text
        numberOfLines={1}
        style={{
          flex: 1,
          fontSize: 17,
          fontWeight: strong ? '700' : '400',
          color: strong ? c.text : c.muted,
          opacity: quiet ? 0.75 : 1,
        }}
      >
        {label}
      </Text>
      {children}
    </Pressable>
  )
}

export function Count({ children }: { children: number }) {
  const c = useColors()
  return (
    <Text
      style={{
        minWidth: 24,
        paddingHorizontal: 7,
        paddingVertical: 2,
        borderRadius: 12,
        overflow: 'hidden',
        textAlign: 'center',
        fontSize: 14,
        fontWeight: '600',
        color: c.onBrand,
        backgroundColor: c.brand,
      }}
    >
      {children > 99 ? '99+' : children}
    </Text>
  )
}

export function ConversationRow({ channel, large }: { channel: Channel; large?: boolean }) {
  const c = useColors()
  const title = channelTitle(channel)
  // Muted looks muted: never bold or dotted. A mention still shows its count.
  const muted = channel.notify === 'muted'
  const unread = channel.unread && !muted
  const { unreadMentions: mentions } = channel
  const said = [
    title,
    muted && 'muted',
    unread && 'unread',
    mentions > 0 && `${mentions} unread ${mentions === 1 ? 'mention' : 'mentions'}`,
  ]
  return (
    <ListRow
      large={large}
      label={title}
      said={said.filter(Boolean).join(', ')}
      strong={unread || (mentions > 0 && !muted)}
      quiet={muted}
      onPress={() => router.push(`/conversation/${channel.id}`)}
      icon={
        channel.kind === 'dm' ? (
          <Avatar channel={channel} size={large ? 40 : 24} />
        ) : (
          <SymbolView
            name={
              channel.kind === 'private'
                ? { android: 'lock', ios: 'lock' }
                : { android: 'tag', ios: 'number' }
            }
            size={20}
            tintColor={unread ? c.text : c.muted}
          />
        )
      }
    >
      {muted ? (
        <SymbolView
          name={{ android: 'notifications_off', ios: 'bell.slash' }}
          size={18}
          tintColor={c.muted}
        />
      ) : null}
      {mentions > 0 ? (
        <Count>{mentions}</Count>
      ) : unread ? (
        <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.brand }} />
      ) : null}
    </ListRow>
  )
}
