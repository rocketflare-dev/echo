/** What comes up from the bottom of the screen, over a conversation. */
import { useColors, useLock } from '@rocketflare/plugin-mobile/native'
import type { ReactNode } from 'react'
import { Modal, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

export function Sheet({
  tall,
  onClose,
  children,
}: {
  /** Nearly the whole screen, so that a keyboard covers only the end of it. */
  tall?: boolean
  onClose: () => void
  children: ReactNode
}) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { covered } = useLock()
  // It would draw over the lock.
  if (covered) return null
  return (
    <Modal
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        onPress={onClose}
        style={{
          backgroundColor: '#00000066',
          ...(tall ? { height: insets.top + 56 } : { flex: 1 }),
        }}
      />
      <View
        accessibilityViewIsModal
        style={{
          paddingTop: 16,
          paddingBottom: insets.bottom + 8,
          backgroundColor: c.surface,
          ...(tall && { flex: 1 }),
        }}
      >
        {children}
      </View>
    </Modal>
  )
}

export function SheetTitle({ title }: { title: string }) {
  const c = useColors()
  return (
    <Text
      accessibilityRole="header"
      style={{ paddingHorizontal: 20, fontSize: 18, fontWeight: '700', color: c.text }}
    >
      {title}
    </Text>
  )
}
