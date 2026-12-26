import { Pressable } from 'react-native'
import { SymbolView, type SymbolViewProps } from '../symbol'

/** A button over a picture, which is dark whatever the app's own colours are. */
export function ViewerTool({
  label,
  icon,
  disabled,
  onPress,
}: {
  label: string
  icon: SymbolViewProps['name']
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: '#ffffff33', borderless: true }}
      style={{
        width: 48,
        height: 48,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <SymbolView name={icon} size={24} tintColor="#ffffff" />
    </Pressable>
  )
}
