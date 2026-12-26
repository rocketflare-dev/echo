/** What stands between and around the messages. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { Pressable, Text, View } from 'react-native'

/** The day they were written, where the unread ones begin, or how many replies there are. */
export function Line({
  label,
  said = label,
  strong,
}: {
  label: string
  /** What a screen reader says. */
  said?: string
  strong?: boolean
}) {
  const c = useColors()
  const rule = <View style={{ flex: 1, height: 1, backgroundColor: strong ? c.brand : c.line }} />
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={said}
      style={{
        minHeight: 32,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 14,
      }}
    >
      {rule}
      <Text style={{ fontSize: 13, fontWeight: '600', color: strong ? c.brand : c.muted }}>
        {label}
      </Text>
      {rule}
    </View>
  )
}

/** Over the end of the list: there is something further down. */
export function Below({ label, onPress }: { label: string; onPress: () => void }) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={{ color: '#ffffff33' }}
      style={{
        position: 'absolute',
        bottom: 12,
        alignSelf: 'center',
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 18,
        borderRadius: 22,
        overflow: 'hidden',
        backgroundColor: c.brand,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: '600', color: c.onBrand }}>{label}</Text>
    </Pressable>
  )
}

/** One quiet line: what is shown may not be all there is. */
export function CatchingUp({ savedAt }: { savedAt: Date | null }) {
  const when = savedAt?.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
  return (
    <Quiet
      text={
        when
          ? `You are offline. Saved ${when}. New messages come when you are connected.`
          : 'Connection lost. Messages will catch up when it returns.'
      }
    />
  )
}

export function Quiet({ text }: { text: string }) {
  const c = useColors()
  return (
    <Text
      accessibilityLiveRegion="polite"
      style={{ paddingHorizontal: 14, paddingVertical: 8, fontSize: 14, color: c.muted }}
    >
      {text}
    </Text>
  )
}
