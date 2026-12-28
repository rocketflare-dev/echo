import { Pressable, Text } from 'react-native'
import type { PolicyLink } from './links'
import { openPolicy } from './usePolicyLinks'

export function LinkText({ label, url, colour }: PolicyLink & { colour: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => openPolicy(url)}
      style={{ minHeight: 48, justifyContent: 'center' }}
    >
      <Text style={{ fontSize: 15, textDecorationLine: 'underline', color: colour }}>{label}</Text>
    </Pressable>
  )
}
