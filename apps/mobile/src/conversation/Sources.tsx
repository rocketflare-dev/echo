import { openLink, useColors, useMobile } from '@rocketflare/plugin-mobile/native'
import type { EchoReply } from '@rocketflare/shared/at-echo/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { Pressable, Text, View } from 'react-native'
import { useChannels } from '../conversations/channels'
import { SymbolView } from '../symbol'
import { LINK } from '../theme'

/** Links to the messages an answer came from. Two from one place are numbered apart. */
export function Sources({ sources }: { sources: EchoReply['sources'] }) {
  const c = useColors()
  const { config } = useMobile()
  // A private source is one the reader is in, so their own list knows it wants a lock.
  const { items } = useChannels()
  if (sources.length === 0) return null
  const names = sources.map(source => source.channelName ?? 'Direct message')
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
      <Text style={{ fontSize: 14, color: c.muted }}>Sources</Text>
      {sources.map((source, i) => {
        const name = names[i] as string
        const nth = names.slice(0, i + 1).filter(other => other === name).length
        const same = names.filter(other => other === name).length > 1
        const locked = items.some(one => one.id === source.channelId && one.kind === 'private')
        const label = `${name}${same ? ` (${nth})` : ''}`
        return (
          <Pressable
            key={source.id}
            accessibilityRole="link"
            accessibilityLabel={`Source: ${label}${locked ? ', private channel' : ''}`}
            onPress={() => openLink(messageHref(source), config)}
            style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 }}
          >
            {source.channelName === null ? null : (
              <SymbolView
                name={locked ? { android: 'lock', ios: 'lock' } : { android: 'tag', ios: 'number' }}
                size={15}
                tintColor={c.muted}
              />
            )}
            <Text style={{ fontSize: 14, color: LINK }}>{label}</Text>
          </Pressable>
        )
      })}
    </View>
  )
}
