import { useColors } from '@rocketflare/plugin-mobile/native'
import { Pressable, Text } from 'react-native'

/** A button beside a message, or under the box. `quiet` has no edge. */
export function SmallButton({
  label,
  said = label,
  main,
  quiet,
  disabled,
  onPress,
}: {
  label: string
  /** What a screen reader says, where the label alone does not say of what. */
  said?: string
  /** The one of several that is likely wanted. */
  main?: boolean
  quiet?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{
        minHeight: 44,
        minWidth: 44,
        maxWidth: '100%',
        paddingHorizontal: 14,
        paddingVertical: 4,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: 1,
        borderColor: main ? c.brand : quiet ? 'transparent' : c.line,
        backgroundColor: main ? c.brand : undefined,
        borderRadius: 10,
        overflow: 'hidden',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: '600', color: main ? c.onBrand : c.text }}>
        {label}
      </Text>
    </Pressable>
  )
}
