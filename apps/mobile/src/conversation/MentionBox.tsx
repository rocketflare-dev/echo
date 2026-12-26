/** The words being written, and over them the people an `@` could mean. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MentionOption } from '@rocketflare/shared/mentions/options'
import type { ReactNode } from 'react'
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native'
import { SymbolView } from '../symbol'
import { picked, queryIn } from './box'
import type { BoxState } from './useBox'
import { useMentionOptions } from './useMentionOptions'

const LINE = 23
/** More than this scrolls inside the box. */
const MOST_LINES = 6

export function MentionBox({
  channel,
  state,
  label,
  echo,
  onText,
  children,
}: {
  channel: Channel
  state: BoxState
  label: string
  /** Echo can be asked from here. */
  echo: boolean
  onText: (text: string) => void
  /** Under the words: what can be added to them, and send. */
  children: ReactNode
}) {
  const c = useColors()
  const { box, put, input, onSelection } = state
  // Nobody to mention in the conversation with Echo: everything said there asks it.
  const query = channel.withEcho ? null : queryIn(box)
  const options = useMentionOptions(channel, query?.q ?? null, echo)
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 8, gap: 6 }}>
      {options.length > 0 ? (
        <ScrollView
          accessibilityLabel="People to mention"
          keyboardShouldPersistTaps="always"
          style={{
            maxHeight: 220,
            borderWidth: 1,
            borderColor: c.line,
            borderRadius: 12,
            backgroundColor: c.surface,
          }}
        >
          {options.map(option => (
            <Suggestion
              key={option.target}
              option={option}
              onPress={() => put(now => picked(now, option.target, option.label))}
            />
          ))}
        </ScrollView>
      ) : null}
      <View
        style={{
          borderWidth: 1,
          borderColor: c.muted,
          borderRadius: 14,
          backgroundColor: c.surface,
        }}
      >
        <TextInput
          ref={input}
          multiline
          value={box.draft.text}
          onChangeText={onText}
          onSelectionChange={({ nativeEvent }) => onSelection(nativeEvent.selection)}
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor={c.muted}
          cursorColor={c.brand}
          selectionHandleColor={c.brand}
          textAlignVertical="top"
          style={{
            minHeight: 44,
            maxHeight: LINE * MOST_LINES + 20,
            paddingHorizontal: 12,
            paddingTop: 11,
            paddingBottom: 6,
            fontSize: 16,
            lineHeight: LINE,
            color: c.text,
          }}
        />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 4,
            paddingBottom: 4,
          }}
        >
          {children}
        </View>
      </View>
    </View>
  )
}

function Suggestion({ option, onPress }: { option: MentionOption; onPress: () => void }) {
  const c = useColors()
  const { label, detail, disabled, target } = option
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Mention ${label}${detail ? `, ${detail}` : ''}`}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      android_ripple={{ color: '#00000014' }}
      style={{ minHeight: 48, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 5 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        {target === 'echo' ? (
          <SymbolView
            name={{ android: 'smart_toy', ios: 'sparkles' }}
            size={18}
            tintColor={c.brand}
          />
        ) : null}
        <Text
          numberOfLines={1}
          style={{ fontSize: 16, fontWeight: '600', color: disabled ? c.muted : c.text }}
        >
          @{label}
        </Text>
      </View>
      {detail ? <Text style={{ fontSize: 13, color: c.muted }}>{detail}</Text> : null}
    </Pressable>
  )
}
