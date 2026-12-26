/** A picture in its place, or why it is not there. The place is as large either way. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { ReactNode } from 'react'
import { ActivityIndicator, Image, Text, View } from 'react-native'
import type { Box } from './Arranged'

export function Tile({
  uri,
  box,
  instead,
  faded,
  onError,
}: {
  uri?: string | null
  box: Box
  /** Said in place of the picture. */
  instead?: string
  faded?: boolean
  onError?: () => void
}) {
  const c = useColors()
  const frame = (inside: ReactNode) => (
    <View
      style={{
        ...box,
        padding: 6,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: c.background,
      }}
    >
      {inside}
    </View>
  )
  if (instead)
    return frame(
      <Text
        numberOfLines={Math.max(1, Math.floor(box.height / 20))}
        style={{ fontSize: 14, textAlign: 'center', color: c.muted }}
      >
        {instead}
      </Text>
    )
  if (!uri) return frame(<ActivityIndicator color={c.muted} />)
  return (
    <Image
      accessible={false}
      source={{ uri }}
      resizeMethod="resize"
      fadeDuration={0}
      onError={onError}
      style={{
        ...box,
        borderRadius: 10,
        backgroundColor: c.background,
        opacity: faded ? 0.6 : 1,
      }}
    />
  )
}
