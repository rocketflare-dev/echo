/** Offers notifications in one row under the bar, until answered. Afterwards they are in More. */
import { messageOf } from '@rocketflare/plugin-mobile/native'
import * as SecureStore from 'expo-secure-store'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { SymbolView } from '../symbol'
import { BAR, HEAD } from '../theme'
import { usePhonePush } from './usePhonePush'

const ANSWERED = 'echo.push-invite'

export function PushInvite() {
  const insets = useSafeAreaInsets()
  const { status, change } = usePhonePush()
  const [answered, setAnswered] = useState(true)
  useEffect(() => {
    SecureStore.getItemAsync(ANSWERED).then(
      held => setAnswered(held !== null),
      () => {}
    )
  }, [])
  const done = () => {
    setAnswered(true)
    SecureStore.setItemAsync(ANSWERED, 'yes').catch(() => {})
  }
  if (answered || status !== 'off') return null
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 48,
        paddingLeft: insets.left + 16,
        paddingRight: insets.right + 6,
        backgroundColor: HEAD.surface,
      }}
    >
      <SymbolView
        name={{ android: 'notifications', ios: 'bell' }}
        size={20}
        tintColor={HEAD.muted}
      />
      <Text
        accessibilityLiveRegion="polite"
        style={{ flex: 1, marginLeft: 12, paddingVertical: 6, fontSize: 15, color: BAR.surface }}
      >
        {change.error ? messageOf(change.error) : 'Get notified of new messages'}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Turn on notifications"
        accessibilityState={{ busy: change.isPending }}
        disabled={change.isPending}
        onPress={() =>
          change.mutate(true, {
            // Android's question closed without an answer is no answer: it is offered again.
            onSuccess: turned => {
              if (turned === 'on') done()
            },
          })
        }
        android_ripple={{ color: '#00000014' }}
        style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12 }}
      >
        {change.isPending ? (
          <ActivityIndicator color={HEAD.mark} />
        ) : (
          <Text style={{ fontSize: 15, fontWeight: '700', color: HEAD.mark }}>Turn on</Text>
        )}
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Skip"
        onPress={done}
        android_ripple={{ color: '#00000014', borderless: true }}
        style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
      >
        <SymbolView name={{ android: 'close', ios: 'xmark' }} size={20} tintColor={HEAD.muted} />
      </Pressable>
    </View>
  )
}
