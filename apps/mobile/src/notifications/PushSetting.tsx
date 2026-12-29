/** The switch for this phone's notifications, in the More tab. */
import { ErrorText, TextButton, useColors } from '@rocketflare/plugin-mobile/native'
import type { ReactNode } from 'react'
import { Switch, Text, View } from 'react-native'
import { openPhoneSettings } from './push'
import { usePhonePush } from './usePhonePush'

export function PushSetting({ heading }: { heading: ReactNode }) {
  const c = useColors()
  const { status, change, test, problem } = usePhonePush()
  if (status === 'none') return null
  return (
    <>
      {heading}
      <View style={{ paddingHorizontal: 20, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48 }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={{ fontSize: 17, color: c.text }}>Notify me on this phone</Text>
            <Text style={{ fontSize: 14, lineHeight: 20, color: c.muted }}>
              Direct messages, mentions and the channels you follow. Only this phone can read them.
            </Text>
          </View>
          <Switch
            accessibilityLabel="Notify me on this phone"
            disabled={change.isPending}
            value={status === 'on'}
            onValueChange={next =>
              status === 'blocked' && next ? openPhoneSettings() : change.mutate(next)
            }
            trackColor={{ true: c.brand, false: c.line }}
            thumbColor={c.surface}
          />
        </View>
        {status === 'blocked' ? (
          <>
            <Text style={{ fontSize: 15, lineHeight: 21, color: c.text }}>
              Your phone is set not to show Echo’s notifications.
            </Text>
            <TextButton label="Open the phone’s settings" onPress={openPhoneSettings} />
          </>
        ) : null}
        {status === 'on' ? (
          <TextButton
            label={test.isSuccess ? 'Sent. Send another' : 'Send a test'}
            onPress={() => test.mutate()}
          />
        ) : null}
        {problem ? <ErrorText>{problem}</ErrorText> : null}
      </View>
    </>
  )
}
