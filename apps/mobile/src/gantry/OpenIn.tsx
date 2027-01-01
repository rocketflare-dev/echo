import { openLink, useMobile } from '@rocketflare/plugin-mobile/native'
import { Pressable, Text } from 'react-native'
import { LINK } from '../theme'

/** A page of Gantry or GitHub, in the browser. */
export function OpenIn({ label, url }: { label: string; url: string }) {
  const { config } = useMobile()
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => openLink(url, config)}
      style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
    >
      <Text style={{ fontSize: 15, fontWeight: '600', color: LINK }}>{label}</Text>
    </Pressable>
  )
}
