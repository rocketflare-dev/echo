/** The head of a conversation: what it is called, what kind it is, and the way to its web page. Of a thread: where it is. */
import { openWeb } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelTitle } from '@rocketflare/shared/channels/names'
import { Stack } from 'expo-router'
import { Pressable, Text, View } from 'react-native'
import { ChannelIcon } from '../conversations/ChannelIcon'
import { Dot } from '../presence/Presence'
import { usePresence } from '../presence/usePresence'
import { SymbolView } from '../symbol'
import { BAR, HEAD } from '../theme'
import { pageOf } from './params'

const KINDS = {
  public: { label: 'Public channel', icon: { android: 'tag', ios: 'number' } },
  community: { label: 'Community channel', icon: { android: 'tag', ios: 'number' } },
  private: { label: 'Private channel', icon: { android: 'lock', ios: 'lock' } },
  dm: { label: 'Direct message', icon: { android: 'chat_bubble', ios: 'bubble.left' } },
  echo: { label: 'Assistant', icon: { android: 'smart_toy', ios: 'sparkles' } },
} as const

/** Where a thread is, in a line below the word. */
const placeOf = (channel: Channel) =>
  channel.kind === 'dm' && !channel.withEcho
    ? `Direct message with ${channelTitle(channel)}`
    : channelTitle(channel)

export function Title({
  channel,
  thread,
  name = '',
}: {
  channel: Channel | null
  thread: boolean
  name?: string
}) {
  const { label, icon } =
    KINDS[channel?.withEcho ? 'echo' : channel?.community ? 'community' : (channel?.kind ?? 'dm')]
  const [person, ...others] = channel?.people ?? []
  const alone = channel?.kind === 'dm' && !channel.withEcho && !thread && others.length === 0
  const presence = usePresence(alone ? person?.id : null)
  const { status } = presence ?? {}
  // In place of "Direct message", which the picture of one person says already.
  const here =
    presence &&
    [presence.active ? 'Active' : 'Away', status && `${status.emoji} ${status.text}`.trim()]
      .filter(Boolean)
      .join(' · ')
  const title = thread ? 'Thread' : channel ? channelTitle(channel) : name
  const below = thread && channel ? placeOf(channel) : (here ?? label)
  const said = thread
    ? `Thread in ${below}, ${label}`
    : [title, label, here].filter(Boolean).join(', ')
  return (
    <Stack.Screen
      options={{
        // Never empty: Android moves an empty title nearer the arrow, and leaves the next one there.
        title: title || ' ',
        headerStyle: { backgroundColor: HEAD.surface },
        headerShadowVisible: true,
        headerTitle: () => (
          <View
            accessible
            accessibilityRole="header"
            accessibilityLabel={channel ? said : title}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
          >
            {channel?.pictureUrl && !thread ? (
              <ChannelIcon channel={channel} size={36} mark={20} tint={HEAD.mark} />
            ) : null}
            <View style={{ flexShrink: 1 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 18, fontWeight: '700', color: BAR.tileText }}
              >
                {title}
              </Text>
              {channel ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  {presence ? (
                    <Dot active={presence.active} on={HEAD.surface} />
                  ) : (
                    <SymbolView name={icon} size={13} tintColor={HEAD.mark} />
                  )}
                  <Text numberOfLines={1} style={{ fontSize: 13, color: HEAD.muted }}>
                    {below}
                  </Text>
                </View>
              ) : null}
            </View>
          </View>
        ),
        headerRight:
          channel && !thread
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    channel.withEcho
                      ? 'Settings, on the web page'
                      : 'Members and settings, on the web page'
                  }
                  onPress={() => openWeb(pageOf(channel.id))}
                  android_ripple={{ color: '#00000014', borderless: true }}
                  style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
                >
                  <SymbolView
                    name={{ android: 'info', ios: 'info.circle' }}
                    size={24}
                    tintColor={HEAD.mark}
                  />
                </Pressable>
              )
            : undefined,
      }}
    />
  )
}
