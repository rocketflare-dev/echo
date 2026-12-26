import { useState } from 'react'
import { Switch, Text, View } from 'react-native'
import { ErrorText, useColors } from '../ui'
import { PROOFS, type Proof } from './ask-person'
import { useLock } from './lock'

const NO_LOCK = `This phone has no ${PROOFS}. Set one in the phone's settings first.`

/** The switch for the app's lock, for a settings screen. Off until the person turns it on. */
export function LockSetting() {
  const c = useColors()
  const { on, turn } = useLock()
  const [proof, setProof] = useState<Proof | null>(null)
  const [busy, setBusy] = useState(false)
  const change = async (next: boolean) => {
    setBusy(true)
    try {
      setProof(await turn(next))
    } catch {
      setProof('cancelled')
    } finally {
      setBusy(false)
    }
  }
  return (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 48 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ fontSize: 17, color: c.text }}>Lock the app</Text>
          <Text style={{ fontSize: 14, lineHeight: 20, color: c.muted }}>
            {`Ask for your ${PROOFS}.`} Screenshots are off while this is on.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Lock the app"
          disabled={busy || on === null}
          value={on === true}
          onValueChange={change}
          trackColor={{ true: c.brand, false: c.line }}
          thumbColor={c.surface}
        />
      </View>
      {proof === 'unavailable' ? <ErrorText>{NO_LOCK}</ErrorText> : null}
    </View>
  )
}
