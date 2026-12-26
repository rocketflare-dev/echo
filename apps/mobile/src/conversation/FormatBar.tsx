/** The formatting a message can have, as buttons over the ones that add to it. */
import type { RefObject } from 'react'
import { ScrollView } from 'react-native'
import type { EnrichedTextInputInstance, OnChangeStateEvent } from 'react-native-enriched-html'
import type { SymbolViewProps } from '../symbol'
import { RoundTool } from './RoundTool'

type Style = Exclude<keyof OnChangeStateEvent, 'alignment' | 'customStyle'>
const BUTTONS: {
  label: string
  style: Style
  icon: SymbolViewProps['name']
  press: (box: EnrichedTextInputInstance) => void
}[] = [
  {
    label: 'Bold',
    style: 'bold',
    icon: { android: 'format_bold', ios: 'bold' },
    press: box => box.toggleBold(),
  },
  {
    label: 'Italic',
    style: 'italic',
    icon: { android: 'format_italic', ios: 'italic' },
    press: box => box.toggleItalic(),
  },
  {
    label: 'Strikethrough',
    style: 'strikeThrough',
    icon: { android: 'strikethrough_s', ios: 'strikethrough' },
    press: box => box.toggleStrikeThrough(),
  },
  {
    label: 'Code',
    style: 'inlineCode',
    icon: { android: 'code', ios: 'chevron.left.forwardslash.chevron.right' },
    press: box => box.toggleInlineCode(),
  },
  {
    label: 'Bulleted list',
    style: 'unorderedList',
    icon: { android: 'format_list_bulleted', ios: 'list.bullet' },
    press: box => box.toggleUnorderedList(),
  },
  {
    label: 'Numbered list',
    style: 'orderedList',
    icon: { android: 'format_list_numbered', ios: 'list.number' },
    press: box => box.toggleOrderedList(),
  },
  {
    label: 'Quote',
    style: 'blockQuote',
    icon: { android: 'format_quote', ios: 'text.quote' },
    press: box => box.toggleBlockQuote(),
  },
  {
    label: 'Code block',
    style: 'codeBlock',
    icon: { android: 'code_blocks', ios: 'curlybraces' },
    press: box => box.toggleCodeBlock(),
  },
]

export function FormatBar({
  input,
  style: now,
}: {
  input: RefObject<EnrichedTextInputInstance | null>
  /** What the text at the caret is. */
  style: OnChangeStateEvent | null
}) {
  return (
    <ScrollView
      horizontal
      accessibilityLabel="Formatting"
      keyboardShouldPersistTaps="always"
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 4 }}
    >
      {BUTTONS.map(({ label, style, icon, press }) => (
        <RoundTool
          key={label}
          label={label}
          icon={icon}
          on={now?.[style].isActive ?? false}
          disabled={now?.[style].isBlocking}
          onPress={() => input.current && press(input.current)}
        />
      ))}
    </ScrollView>
  )
}
