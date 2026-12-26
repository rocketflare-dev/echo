import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { View } from 'react-native'
import { PersonPhoto } from '../files/PersonPhoto'
import { SymbolView } from '../symbol'

/** A channel's picture, or its `#`. A private one keeps its lock, on the picture too. */
export function ChannelIcon({
  channel: { kind, pictureUrl },
  size,
  mark = size,
  tint,
}: {
  channel: Pick<Channel, 'kind' | 'pictureUrl'>
  size: number
  /** How large the `#` or the lock is where there is no picture. */
  mark?: number
  tint: string
}) {
  const c = useColors()
  const lock = { android: 'lock', ios: 'lock' } as const
  const sign = (
    <SymbolView
      name={kind === 'private' ? lock : { android: 'tag', ios: 'number' }}
      size={mark}
      tintColor={tint}
    />
  )
  if (!pictureUrl) return sign
  return (
    <View>
      <PersonPhoto
        key={pictureUrl}
        url={pictureUrl}
        style={{ width: size, height: size, borderRadius: size / 5 }}
        otherwise={sign}
      />
      {kind === 'private' ? (
        <View
          style={{
            position: 'absolute',
            right: -4,
            bottom: -4,
            padding: 1,
            borderRadius: 4,
            backgroundColor: c.text,
          }}
        >
          <SymbolView name={lock} size={size * 0.36} tintColor={c.surface} />
        </View>
      ) : null}
    </View>
  )
}
