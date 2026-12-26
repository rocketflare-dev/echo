import { ErrorText, messageOf, useColors } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { saysOutside } from '@rocketflare/shared/mentions/options'
import { Text, View } from 'react-native'
import { SmallButton } from './SmallButton'
import { useOutsiders } from './useOutsiders'

/** Told to the author only: whom they mentioned who has not been reached. */
export function OutsiderNotice({ channel, rootId }: { channel: Channel; rootId: string | null }) {
  const c = useColors()
  const { people, clear, add } = useOutsiders({ channelId: channel.id, rootId })
  if (people.length === 0) return null
  return (
    <View
      accessibilityLiveRegion="polite"
      style={{
        paddingHorizontal: 14,
        paddingTop: 8,
        gap: 4,
        borderTopWidth: 1,
        borderColor: c.line,
      }}
    >
      <Text style={{ fontSize: 15, lineHeight: 21, color: c.text }}>{saysOutside(people)}</Text>
      {add.isError ? <ErrorText>{messageOf(add.error)}</ErrorText> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {channel.kind === 'dm' ? null : (
          <SmallButton
            label="Add to channel"
            disabled={add.isPending}
            onPress={() => add.mutate()}
          />
        )}
        <SmallButton quiet label="Dismiss" onPress={clear} />
      </View>
    </View>
  )
}
