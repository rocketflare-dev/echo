/** Faces typed with punctuation, `:)`, and the emoji each one means. Pure. */
import { type Inline, parseMessage, writeMessage } from '../messages/format'

/** Finished by its last sign, so it turns as that is typed. */
const SIGNS: Record<string, string> = {
  ':)': '\u{1f642}',
  ':-)': '\u{1f642}',
  ';)': '\u{1f609}',
  ';-)': '\u{1f609}',
  ':(': '\u{1f641}',
  ':-(': '\u{1f641}',
  ":'(": '\u{1f622}',
  '>:(': '\u{1f620}',
}
/** Could be the start of something longer (`:party:`, `<30`), so it turns only once the word has ended. */
const WORDS: Record<string, string> = {
  ':D': '\u{1f604}',
  ':-D': '\u{1f604}',
  ':P': '\u{1f61b}',
  ':p': '\u{1f61b}',
  ':-P': '\u{1f61b}',
  ':-p': '\u{1f61b}',
  ':O': '\u{1f62e}',
  ':o': '\u{1f62e}',
  ':-O': '\u{1f62e}',
  ':-o': '\u{1f62e}',
  ':/': '\u{1f615}',
  ':-/': '\u{1f615}',
  ':|': '\u{1f610}',
  ':-|': '\u{1f610}',
  '<3': '\u2764\ufe0f',
  '</3': '\u{1f494}',
}
const ALL = { ...SIGNS, ...WORDS }

const oneOf = (faces: Record<string, string>) =>
  Object.keys(faces)
    .sort((a, b) => b.length - a.length)
    .map(face => face.replace(/[()|/\\^$*+?.-]/g, '\\$&'))
    .join('|')
/** Only as a word of its own: `10:30`, `https://` and `f(x:)` hold none. `\ufffc` is a mention or a picture. */
const BEFORE = '(?<![^\\s(\\ufffc])'
const AFTER = '(?=$|[\\s.,!?)])'

/** Keyboards that curl quotes write `:’(`. */
export const emoticon = (face: string): string | undefined => ALL[face.replace('\u2019', "'")]

const curly = (source: string) => source.replaceAll("'", "['\u2019]")

/** Right before the caret, as its last sign is typed. */
export const SIGNS_TYPED = new RegExp(`${BEFORE}(${curly(oneOf(SIGNS))})$`)
/** Right before the caret, with what ended the word. */
export const WORDS_TYPED = new RegExp(`${BEFORE}(${oneOf(WORDS)})([\\s.,!?)])$`)
/** At the very end: nothing has ended the word yet. */
export const WORDS_LAST = new RegExp(`${BEFORE}(${oneOf(WORDS)})$`)

const EACH = new RegExp(`${BEFORE}(${curly(oneOf(ALL))})${AFTER}`, 'g')

/** `before` and `after`: the letters beside these words, which can be formatted differently. */
type Change = (text: string, near: { before: string; after: string; last: boolean }) => string

function changed(body: string, change: Change): string {
  const blocks = parseMessage(body)
  let any = false
  const line = (content: readonly Inline[], last: boolean) => {
    const words = (i: number) => {
      const part = content[i]
      return part?.kind === 'text' ? part.text : ''
    }
    return content.map((part, i): Inline => {
      if (part.kind !== 'text' || part.named || part.marks.includes('code')) return part
      const text = change(part.text, {
        before: words(i - 1).slice(-1),
        after: words(i + 1).slice(0, 1),
        last: last && i === content.length - 1,
      })
      if (text !== part.text) any = true
      return { ...part, text }
    })
  }
  const next = blocks.map((block, i) => {
    const end = i === blocks.length - 1
    const lines = (all: readonly Inline[][]) =>
      all.map((one, n) => line(one, end && n === all.length - 1))
    if (block.kind === 'line') return { ...block, content: line(block.content, end) }
    if (block.kind === 'quote') return { ...block, lines: lines(block.lines) }
    if (block.kind === 'code') return block
    return { ...block, items: lines(block.items) }
  })
  // As it was, to the letter, when there is nothing to turn.
  return any ? writeMessage(next) : body
}

/** Every one in a message, for a box that cannot turn them as they are typed. Never in code. */
export const withEmoticons = (body: string) =>
  changed(body, (text, { before, after }) =>
    text.replace(EACH, (face: string, _face: string, at: number) => {
      const joined =
        (at === 0 && /[^\s(]/.test(before)) ||
        (at + face.length === text.length && /[^\s.,!?)]/.test(after))
      return joined ? face : (emoticon(face) ?? face)
    })
  )

/** The one a message ends with, which was sent before its word had ended. */
export const withLastEmoticon = (body: string) =>
  changed(body, (text, { before, last }) =>
    last
      ? text.replace(WORDS_LAST, (face: string, _face: string, at: number) =>
          at === 0 && /[^\s(]/.test(before) ? face : (emoticon(face) ?? face)
        )
      : text
  )
