import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { personName } from '@rocketflare/shared/channels/names'
import { Text, View } from 'react-native'
import { PersonPhoto } from '../files/PersonPhoto'
import { SymbolView } from '../symbol'

/** Who a direct message is with: Echo, the one person's picture or first letter, or how many people. */
export function Avatar({ channel, size }: { channel: Channel; size: number }) {
  const c = useColors()
  const [person, ...others] = channel.people
  const shape = { width: size, height: size, borderRadius: size / 4 }
  const letter = person ? personName(person).charAt(0).toUpperCase() : '?'
  const drawn = (
    <View
      style={{
        ...shape,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: channel.withEcho ? c.brand : c.line,
      }}
    >
      {channel.withEcho ? (
        <SymbolView
          name={{ android: 'smart_toy', ios: 'sparkles' }}
          size={size * 0.62}
          tintColor={c.onBrand}
        />
      ) : (
        <Text
          allowFontScaling={false}
          style={{ fontSize: size * 0.46, fontWeight: '600', color: c.text }}
        >
          {others.length > 0 ? channel.people.length : letter}
        </Text>
      )}
    </View>
  )
  if (!person?.avatarUrl || others.length > 0) return drawn
  return (
    <PersonPhoto key={person.avatarUrl} url={person.avatarUrl} style={shape} otherwise={drawn} />
  )
}
