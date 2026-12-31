/** The words being written, over them the people an `@` or the emoji a `:` could mean, and under them the formatting. */
import { useColors } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MentionOption } from '@rocketflare/shared/mentions/options'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, ScrollView, Text, View } from 'react-native'
import { EnrichedTextInput, type HtmlStyle } from 'react-native-enriched-html'
import { OwnPicture } from '../emoji/OwnPicture'
import type { Found } from '../files/chosen'
import { pastedPictures } from '../files/pasted'
import { SymbolView } from '../symbol'
import { CODE, MENTION } from '../theme'
import { emojiIn, faceIn, isClosed } from './box'
import { FormatBar } from './FormatBar'
import { RoundTool } from './RoundTool'
import type { BoxState } from './useBox'
import { useEmojiOptions } from './useEmojiOptions'
import { useMentionOptions } from './useMentionOptions'

const LINE = 23
/** More than this scrolls inside the box. */
const MOST_LINES = 6

const NO_INDICATORS = [':']
const INDICATORS = ['@', ':']
/** One line of what a mark does as it is typed; the rest are read when the message is sent. */
const SHORTCUTS = [
  { trigger: '- ', style: 'unordered_list' as const },
  { trigger: '1. ', style: 'ordered_list' as const },
  { trigger: '> ', style: 'blockquote' as const },
]

export function MentionBox({
  channel,
  state,
  label,
  echo,
  onText,
  onPictures,
  tools,
  children,
}: {
  channel: Channel
  state: BoxState
  label: string
  /** Echo can be asked from here. */
  echo: boolean
  onText: (text: string) => void
  /** Pictures were pasted in, from the clipboard or the keyboard. */
  onPictures: (found: Found[]) => void
  /** Under the words: what can be added to them. */
  tools?: ReactNode
  /** Send, or save. */
  children: ReactNode
}) {
  const c = useColors()
  const { input, html, query, style, mention, emoji } = state
  const [formatting, setFormatting] = useState(false)
  // Nobody to mention in the conversation with Echo: everything said there asks it.
  const who = query?.indicator === '@' && !channel.withEcho ? query.q : null
  const options = useMentionOptions(channel, who, echo)
  const { found, named } = useEmojiOptions(emojiIn(query))
  const written = isClosed(query) ? named : faceIn(query)
  useEffect(() => {
    if (written) emoji(written)
  }, [written, emoji])

  const htmlStyle: HtmlStyle = {
    mention: {
      '@': { ...MENTION.other, textDecorationLine: 'none' },
      // An emoji from the list is only that.
      ':': { color: c.text, backgroundColor: 'transparent', textDecorationLine: 'none' },
    },
    code: { color: c.text, backgroundColor: CODE.inline.backgroundColor },
    codeblock: { color: c.text, backgroundColor: CODE.block.backgroundColor, borderRadius: 8 },
    blockquote: { borderColor: c.muted, borderWidth: 3, gapWidth: 10, color: c.text },
    ul: { bulletColor: c.text, bulletSize: 6, marginLeft: 8, gapWidth: 10 },
    ol: { markerColor: c.text, marginLeft: 8, gapWidth: 8 },
  }
  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 8, gap: 6 }}>
      {options.length > 0 || found.length > 0 ? (
        <ScrollView
          accessibilityLabel={options.length > 0 ? 'People to mention' : 'Emoji'}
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
              onPress={() => mention(option.target, option.label)}
            />
          ))}
          {options.length > 0
            ? null
            : found.map(one => (
                <Pressable
                  key={one.emoji}
                  accessibilityRole="button"
                  accessibilityLabel={`Emoji ${one.name}`}
                  onPress={() => emoji(one.emoji)}
                  android_ripple={{ color: '#00000014' }}
                  style={{
                    minHeight: 44,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 10,
                    paddingHorizontal: 12,
                  }}
                >
                  {one.own ? (
                    <OwnPicture emoji={one.own} size={26} />
                  ) : (
                    <Text style={{ fontSize: 21 }}>{one.emoji}</Text>
                  )}
                  <Text numberOfLines={1} style={{ flex: 1, fontSize: 16, color: c.text }}>
                    :{one.name}:
                  </Text>
                </Pressable>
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
        <EnrichedTextInput
          ref={input}
          defaultValue={html}
          mentionIndicators={channel.withEcho ? NO_INDICATORS : INDICATORS}
          textShortcuts={SHORTCUTS}
          // Addresses are found when the message is shown.
          linkRegex={null}
          onChangeText={({ nativeEvent }) => onText(nativeEvent.value)}
          onChangeState={({ nativeEvent }) => state.onStyle(nativeEvent)}
          onPasteImages={({ nativeEvent }) => onPictures(pastedPictures(nativeEvent.images))}
          onStartMention={indicator => state.onQuery(indicator, '')}
          onChangeMention={({ indicator, text }) => state.onQuery(indicator, text)}
          onEndMention={state.onQueryEnd}
          accessibilityLabel={label}
          placeholder={label}
          placeholderTextColor={c.muted}
          cursorColor={c.brand}
          htmlStyle={htmlStyle}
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
        {formatting ? <FormatBar input={input} style={style} /> : null}
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 4,
            paddingBottom: 4,
          }}
        >
          {tools}
          <RoundTool
            label="Formatting"
            icon={{ android: 'text_format', ios: 'textformat' }}
            on={formatting}
            onPress={() => setFormatting(now => !now)}
          />
          <View style={{ flex: 1 }} />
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
