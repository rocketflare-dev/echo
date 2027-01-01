/** What this reader may do with it now, as buttons (`offerOf`). One that ends, starts or spends asks first. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { GantryThing } from '@rocketflare/shared/gantry/index'
import { type GantryForm, type GantryPress, offerOf } from '@rocketflare/shared/gantry/offer'
import { useState } from 'react'
import { Keyboard, Text, View } from 'react-native'
import { SmallButton } from '../conversation/SmallButton'
import { say } from '../conversation/say'
import { FormSheet } from './FormSheet'
import { OpenIn } from './OpenIn'
import type { Press } from './Thing'

export function Offered({
  thing,
  busy,
  problem,
  press,
}: {
  thing: GantryThing
  busy: boolean
  /** What went wrong with the last press. */
  problem?: string
  press: Press
}) {
  const c = useColors()
  const [form, setForm] = useState<GantryForm | null>(null)
  const { link, says, buttons } = offerOf(thing)
  if (says) return <Text style={{ paddingTop: 4, fontSize: 14, color: c.muted }}>{says}</Text>
  if (!link && !buttons.length) return null
  const ask = ({ act, done, sure }: GantryPress) => {
    if (!sure) return press(act, done)
    say(sure.title, sure.message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: sure.confirm,
        style: sure.ends ? 'destructive' : 'default',
        onPress: () => press(act, done),
      },
    ])
  }
  return (
    <View
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: 8,
        paddingTop: 6,
        paddingBottom: 6,
      }}
    >
      {link ? <OpenIn {...link} /> : null}
      {buttons.map((button, i) => (
        <SmallButton
          // biome-ignore lint/suspicious/noArrayIndexKey: two options may read the same, and they never move
          key={i}
          label={button.label}
          main={button.look === 'main'}
          quiet={button.look === 'quiet'}
          disabled={busy}
          onPress={() => {
            Keyboard.dismiss()
            if ('form' in button) setForm(button.form)
            else ask(button)
          }}
        />
      ))}
      {form ? (
        <FormSheet
          form={form}
          busy={busy}
          problem={problem}
          press={press}
          onClose={() => setForm(null)}
        />
      ) : null}
    </View>
  )
}
