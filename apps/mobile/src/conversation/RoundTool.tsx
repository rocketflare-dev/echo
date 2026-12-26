import { useColors } from '@rocketflare/plugin-mobile/native'
import { Pressable } from 'react-native'
import { SymbolView, type SymbolViewProps } from '../symbol'

/** A button in the box: `solid` for the one that sends or saves. */
export function RoundTool({
  label,
  icon,
  solid,
  disabled,
  onPress,
}: {
  label: string
  icon: SymbolViewProps['name']
  solid?: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: solid ? '#ffffff33' : '#00000014' }}
      style={{
        width: 44,
        height: 44,
        borderRadius: solid ? 12 : 22,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: solid ? (disabled ? c.background : c.brand) : undefined,
      }}
    >
      <SymbolView name={icon} size={22} tintColor={solid && !disabled ? c.onBrand : c.muted} />
    </Pressable>
  )
}
