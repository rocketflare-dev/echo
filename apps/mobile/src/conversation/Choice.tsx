import { useColors } from '@rocketflare/plugin-mobile/native'
import { Pressable, Text } from 'react-native'
import { SymbolView, type SymbolViewProps } from '../symbol'

/** One line of a menu in a sheet. */
export function Choice({
  label,
  icon,
  danger,
  onPress,
}: {
  label: string
  icon: SymbolViewProps['name']
  danger?: boolean
  onPress: () => void
}) {
  const c = useColors()
  const colour = danger ? c.danger : c.text
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{
        minHeight: 52,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
        paddingHorizontal: 20,
      }}
    >
      <SymbolView name={icon} size={22} tintColor={colour} />
      <Text style={{ fontSize: 17, color: colour }}>{label}</Text>
    </Pressable>
  )
}
