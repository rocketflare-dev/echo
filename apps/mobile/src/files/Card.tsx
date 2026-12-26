/** A file by its name, kind and size. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { typeName } from '@rocketflare/shared/files/show'
import type { ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import { SymbolView } from '../symbol'
import { saysSize } from './words'

export function Card({
  file,
  about,
  said,
  onPress,
  onLongPress,
  children,
}: {
  file: MessageFile
  /** In place of its kind and size, while something is being done with it. */
  about?: string
  said?: string
  onPress?: () => void
  onLongPress?: () => void
  children?: ReactNode
}) {
  const c = useColors()
  const details = `${typeName(file)} · ${saysSize(file.sizeBytes)}`
  return (
    <View
      style={{
        maxWidth: 360,
        minHeight: 56,
        flexDirection: 'row',
        alignItems: 'center',
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 10,
        overflow: 'hidden',
      }}
    >
      <Pressable
        accessible
        accessibilityRole={onPress ? 'button' : undefined}
        accessibilityLabel={`${said ? `${said} ` : ''}${file.name}, ${about ?? details}`}
        disabled={!onPress}
        onPress={onPress}
        onLongPress={onLongPress}
        android_ripple={{ color: '#00000014' }}
        style={{
          flex: 1,
          minHeight: 56,
          paddingHorizontal: 12,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <SymbolView name={{ android: 'description', ios: 'doc' }} size={24} tintColor={c.muted} />
        <View style={{ flex: 1, paddingVertical: 6 }}>
          <Text
            numberOfLines={1}
            ellipsizeMode="middle"
            style={{ fontSize: 16, fontWeight: '500', color: c.text }}
          >
            {file.name}
          </Text>
          <Text style={{ fontSize: 14, color: c.muted }}>{about ?? details}</Text>
        </View>
      </Pressable>
      {children}
    </View>
  )
}
