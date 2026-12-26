/** All the emoji there is a name for, and a box for any other. It fills a tall `Sheet`. */
import { ErrorText, Input, useColors } from '@rocketflare/plugin-mobile/native'
import { emojiNamed } from '@rocketflare/shared/reactions/common'
import { useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { isOneEmoji } from './one-emoji'
import { SheetTitle } from './Sheet'
import { SmallButton } from './SmallButton'

const WRONG = 'Use one emoji'

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const c = useColors()
  const [q, setQ] = useState('')
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const shown = emojiNamed(q)
  const add = () => {
    const emoji = typed.trim()
    if (isOneEmoji(emoji)) onPick(emoji)
    else setWrong(true)
  }
  return (
    <>
      <SheetTitle title="Add a reaction" />
      <View style={{ gap: 10, paddingHorizontal: 20, paddingTop: 12 }}>
        <Input
          accessibilityLabel="Search emoji"
          placeholder="Search by name"
          value={q}
          onChangeText={setQ}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Input
              accessibilityLabel="Any emoji"
              placeholder="Or type any emoji"
              value={typed}
              onChangeText={text => {
                setTyped(text)
                setWrong(false)
              }}
              onSubmitEditing={add}
              autoCorrect={false}
            />
          </View>
          <SmallButton label="Add" said="Add this emoji" disabled={!typed.trim()} onPress={add} />
        </View>
        {wrong ? <ErrorText>{WRONG}</ErrorText> : null}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flex: 1, marginTop: 8 }}>
        {shown.length === 0 ? (
          <Text style={{ padding: 20, fontSize: 15, color: c.muted }}>
            None by that name. Type it above.
          </Text>
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14 }}>
          {shown.map(([emoji, words]) => (
            <EmojiButton key={emoji} emoji={emoji} said={words} onPress={() => onPick(emoji)} />
          ))}
        </View>
      </ScrollView>
    </>
  )
}

export function EmojiButton({
  emoji,
  said,
  onPress,
}: {
  emoji: string
  said: string
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      onPress={onPress}
      android_ripple={{ color: '#00000014', borderless: true }}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
    >
      <Text style={{ fontSize: 25 }}>{emoji}</Text>
    </Pressable>
  )
}
