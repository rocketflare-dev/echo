/**
 * Whether typed text is one emoji. The shared rule (`emojiSchema`) counts with `Intl.Segmenter`, which a
 * phone's engine does not have, so here the shapes an emoji can take are spelled out. It is only to say so
 * before sending: the server still decides, by the shared rule.
 */
const PICTURE = '\\p{Extended_Pictographic}(?:\\ufe0f|\\p{Emoji_Modifier})?'
const FLAG = '\\p{Regional_Indicator}{2}'
const KEYCAP = '[0-9#*]\\ufe0f?\\u20e3'
/** England, Scotland and Wales: a black flag, then letters that are not drawn. */
const REGION = '\\u{1f3f4}[\\u{e0030}-\\u{e007a}]+\\u{e007f}'
const ONE = new RegExp(`^(?:${FLAG}|${KEYCAP}|${REGION}|${PICTURE}(?:\\u200d${PICTURE})*)$`, 'u')

export const isOneEmoji = (text: string) => text.length <= 40 && ONE.test(text)
