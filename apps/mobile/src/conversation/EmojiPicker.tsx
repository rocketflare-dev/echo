/** All the emoji there is a name for, and a box for any other. It fills a tall `Sheet`. */
import { ErrorText, Input, useColors } from '@rocketflare/plugin-mobile/native'
import { emojiToken } from '@rocketflare/shared/custom-emoji/index'
import { emojiNamed } from '@rocketflare/shared/reactions/common'
import { type ReactNode, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { useOwnEmoji } from '../emoji/OwnEmojiProvider'
import { OwnPicture } from '../emoji/OwnPicture'
import { MOST_SHOWN, ownIn, ownNamed } from '../emoji/own'
import { isOneEmoji } from './one-emoji'
import { SheetTitle } from './Sheet'
import { SmallButton } from './SmallButton'

const WRONG = 'Use one emoji'
const ROWS = { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 14 } as const
const HEADING = {
  paddingHorizontal: 20,
  paddingVertical: 6,
  fontSize: 14,
  fontWeight: '600',
} as const

export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const c = useColors()
  const [q, setQ] = useState('')
  const [typed, setTyped] = useState('')
  const [wrong, setWrong] = useState(false)
  const { items, find } = useOwnEmoji()
  const own = ownNamed(items, q)
  const shown = emojiNamed(q)
  const add = () => {
    const emoji = typed.trim()
    if (isOneEmoji(emoji) || ownIn(emoji, find)) onPick(emoji)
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
        {shown.length + own.length === 0 ? (
          <Text style={{ padding: 20, fontSize: 15, color: c.muted }}>
            None by that name. Type it above.
          </Text>
        ) : null}
        {own.length > 0 ? (
          <View style={{ paddingBottom: 8 }}>
            <Text accessibilityRole="header" style={{ ...HEADING, color: c.muted }}>
              This workspace
            </Text>
            <View style={ROWS}>
              {own.slice(0, MOST_SHOWN).map(one => (
                <EmojiButton
                  key={one.id}
                  said={one.name}
                  onPress={() => onPick(emojiToken(one.name))}
                >
                  <OwnPicture emoji={one} size={30} />
                </EmojiButton>
              ))}
            </View>
            {own.length > MOST_SHOWN ? (
              <Text style={{ paddingHorizontal: 20, fontSize: 14, color: c.muted }}>
                {own.length - MOST_SHOWN} more. Search by name to find one.
              </Text>
            ) : null}
            {shown.length > 0 ? (
              <Text accessibilityRole="header" style={{ ...HEADING, color: c.muted }}>
                Standard
              </Text>
            ) : null}
          </View>
        ) : null}
        <View style={ROWS}>
          {shown.map(([emoji, words]) => (
            <EmojiButton key={emoji} said={words} onPress={() => onPick(emoji)}>
              <Text style={{ fontSize: 25 }}>{emoji}</Text>
            </EmojiButton>
          ))}
        </View>
      </ScrollView>
    </>
  )
}

function EmojiButton({
  said,
  onPress,
  children,
}: {
  said: string
  onPress: () => void
  children: ReactNode
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={said}
      onPress={onPress}
      android_ripple={{ color: '#00000014', borderless: true }}
      style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}
    >
      {children}
    </Pressable>
  )
}
