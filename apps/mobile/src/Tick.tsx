/** A box to tick, or one choice of several. The words beside it are part of what is tapped. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { Pressable, Text } from 'react-native'
import { SymbolView, type SymbolViewProps } from './symbol'

const ICONS = {
  checkbox: {
    on: { android: 'check_box', ios: 'checkmark.square.fill' },
    off: { android: 'check_box_outline_blank', ios: 'square' },
  },
  radio: {
    on: { android: 'radio_button_checked', ios: 'largecircle.fill.circle' },
    off: { android: 'radio_button_unchecked', ios: 'circle' },
  },
} as const satisfies Record<string, Record<'on' | 'off', SymbolViewProps['name']>>

export function Tick({
  role = 'checkbox',
  label,
  checked,
  disabled,
  onPress,
}: {
  role?: 'checkbox' | 'radio'
  label: string
  checked: boolean
  disabled?: boolean
  onPress: () => void
}) {
  const c = useColors()
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{
        minHeight: 48,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        paddingVertical: 6,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <SymbolView
        name={ICONS[role][checked ? 'on' : 'off']}
        size={24}
        tintColor={checked ? c.brand : c.muted}
      />
      <Text style={{ flex: 1, fontSize: 16, lineHeight: 23, color: c.text }}>{label}</Text>
    </Pressable>
  )
}
