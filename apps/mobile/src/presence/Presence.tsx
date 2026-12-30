import { useColors } from '@rocketflare/plugin-mobile/native'
import { Text, View } from 'react-native'
import { ACTIVE } from '../theme'
import { usePresence } from './usePresence'

/** Filled when active, a ring when away: never colour alone. `on` is what is behind it. */
export function Dot({ active, size = 10, on }: { active: boolean; size?: number; on: string }) {
  const c = useColors()
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: active ? ACTIVE : c.muted,
        backgroundColor: active ? ACTIVE : on,
      }}
    />
  )
}

/** Beside a name. Said by whoever draws the name. */
export function StatusEmoji({ userId }: { userId: string | null | undefined }) {
  const status = usePresence(userId)?.status
  return status ? <Text style={{ fontSize: 14 }}>{status.emoji}</Text> : null
}
