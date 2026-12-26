import { SymbolView as Drawn, type SymbolViewProps } from 'expo-symbols'
import { Platform, useWindowDimensions } from 'react-native'

export type { AndroidSymbol, SFSymbol, SymbolViewProps } from 'expo-symbols'

/**
 * Use this and not the one in `expo-symbols`. On Android a symbol is a letter, which grows with the
 * phone's text size while the box round it does not, and is then cut off. Here it keeps its size.
 */
export function SymbolView({ size = 24, style, ...props }: SymbolViewProps) {
  const { fontScale } = useWindowDimensions()
  return (
    <Drawn
      {...props}
      size={Platform.OS === 'android' ? size / fontScale : size}
      style={[{ width: size, height: size }, style]}
    />
  )
}
