/**
 * How a message is formatted. Its body stays plain text, with marks a person can type anywhere:
 *
 *   *bold*  _italic_  ~strike~  `code`     at the edges of words, within one line
 *   "- " or "• "   "1. "   "> "            at the start of a line
 *   ```                                    around lines of code
 *   [words](https://example.com)           a link with words of its own
 *   \                                      before a mark, to show the mark itself
 *
 * `snake_case`, `2*3*4` and a mark with no partner are left alone. Pure: the message box, the message
 * list, search and notifications all read a body through here.
 */
import { ECHO_NAME } from '../at-echo/index'
import { mentionLabel, type Named } from '../mentions/draft'
import { CHANNEL_MENTION, type MentionPart, personMention, splitMentions } from '../mentions/index'
import { linkAddress, mayName, namedLinkAt, splitLinks, writeNamedLink } from './links'

export type Mark = 'bold' | 'italic' | 'strike' | 'code'
export type Mention = Exclude<MentionPart, { kind: 'text' }>
export type Inline = { marks: Mark[] } & (
  | {
      kind: 'text'
      text: string
      href?: string
      /** The words are the link's own, not the address. */
      named?: boolean
    }
  | Mention
)

export type Block =
  | { kind: 'line'; content: Inline[] }
  | { kind: 'quote'; lines: Inline[][] }
  | { kind: 'bullets'; items: Inline[][] }
  | { kind: 'numbers'; start: number; items: Inline[][] }
  | { kind: 'code'; text: string }

const MARKS: readonly Mark[] = ['bold', 'italic', 'strike', 'code']
const SIGN: Record<Mark, string> = { bold: '*', italic: '_', strike: '~', code: '`' }
const MARK_OF: Record<string, Mark> = { '*': 'bold', _: 'italic', '~': 'strike' }
const ESCAPABLE = /[*_~`\\>\-•.)]/

// ---- Reading ------------------------------------------------------------------------------------

/** One character, or one mention. */
interface Unit {
  char: string
  /** Never a mark. */
  fixed?: boolean
  code?: boolean
  href?: string
  named?: boolean
  mention?: Mention
}

const isWord = (unit: Unit | undefined) =>
  !!unit && !unit.code && !unit.mention && !unit.named && /[\p{L}\p{N}]/u.test(unit.char)
const isSpace = (unit: Unit | undefined) => !unit || (!unit.mention && /\s/.test(unit.char))
const isSign = (unit: Unit | undefined, sign: string) => !!unit && !unit.fixed && unit.char === sign

/** A mark counts only at the edge of a word, and never doubled. */
const opens = (units: readonly Unit[], i: number, sign: string) =>
  isSign(units[i], sign) &&
  !isWord(units[i - 1]) &&
  !isSign(units[i - 1], sign) &&
  !isSpace(units[i + 1]) &&
  !isSign(units[i + 1], sign)
const closes = (units: readonly Unit[], i: number, sign: string) =>
  isSign(units[i], sign) &&
  !isWord(units[i + 1]) &&
  !isSign(units[i + 1], sign) &&
  !isSpace(units[i - 1]) &&
  !isSign(units[i - 1], sign)

/** Where the partner of a mark at `i` is, or -1. */
function partner(units: readonly Unit[], i: number, to: number, sign: string) {
  for (let end = i + 2; end < to; end++) if (closes(units, end, sign)) return end
  return -1
}

/** A line as units: mentions, code, escaped marks and addresses are settled here. */
function unitsOf(line: string): Unit[] {
  const units: Unit[] = []
  for (const part of splitMentions(line)) {
    if (part.kind !== 'text') {
      units.push({ char: '', fixed: true, mention: part })
      continue
    }
    const raw: Unit[] = [...part.text].map(char => ({ char }))
    /** Where each character starts: an emoji takes two places. */
    const starts: number[] = []
    let start = 0
    for (const { char } of raw) {
      starts.push(start)
      start += char.length
    }
    let words = ''
    const flush = () => {
      for (const { text, href } of splitLinks(words))
        for (const char of text) units.push(href ? { char, fixed: true, href } : { char })
      words = ''
    }
    let lonely = false
    for (let i = 0; i < raw.length; i++) {
      const char = raw[i]?.char ?? ''
      const next = raw[i + 1]?.char
      const link = char === '[' ? namedLinkAt(part.text, starts[i] as number) : null
      if (link) {
        flush()
        for (const one of link.text)
          units.push({ char: one, fixed: true, href: link.href, named: true })
        i += [...part.text.slice(starts[i], (starts[i] as number) + link.length)].length - 1
        continue
      }
      // Before what would be a link, and nowhere else, `\\[` is only its bracket.
      const bracket = next === '[' && namedLinkAt(part.text, starts[i + 1] as number)
      if (char === '\\' && next && (bracket || ESCAPABLE.test(next))) {
        flush()
        units.push({ char: next, fixed: true })
        i++
        continue
      }
      if (char === '`' && !lonely && opens(raw, i, char)) {
        const end = partner(raw, i, raw.length, char)
        if (end > 0) {
          flush()
          for (const unit of raw.slice(i + 1, end)) units.push({ ...unit, fixed: true, code: true })
          i = end
          continue
        }
        lonely = true
      }
      words += char
    }
    flush()
  }
  return units
}

export const sameMarks = (a: readonly Mark[], b: readonly Mark[]) =>
  a.length === b.length && a.every(mark => b.includes(mark))

/** The same words with neighbours of one kind joined. */
function joined(content: readonly Inline[]): Inline[] {
  const parts: Inline[] = []
  for (const part of content) {
    const last = parts.at(-1)
    if (part.kind !== 'text') parts.push(part)
    else if (!part.text) continue
    else if (
      last?.kind === 'text' &&
      last.href === part.href &&
      last.named === part.named &&
      sameMarks(last.marks, part.marks)
    )
      parts[parts.length - 1] = { ...last, text: last.text + part.text }
    else parts.push(part)
  }
  return parts
}

/** One line's words, cut where the formatting changes. */
export function parseLine(line: string): Inline[] {
  const units = unitsOf(line)
  const parts: Inline[] = []
  const walk = (from: number, to: number, marks: Mark[]) => {
    // A mark with no partner further on leaves none for the later ones either.
    const lonely = new Set<string>()
    for (let i = from; i < to; i++) {
      const unit = units[i] as Unit
      const { char } = unit
      const mark = MARK_OF[char]
      if (mark && !marks.includes(mark) && !lonely.has(char) && opens(units, i, char)) {
        const end = partner(units, i, to, char)
        if (end > 0) {
          walk(i + 1, end, [...marks, mark])
          i = end
          continue
        }
        lonely.add(char)
      }
      const own: Mark[] = unit.code ? [...marks, 'code'] : marks
      parts.push(
        unit.mention
          ? { ...unit.mention, marks: own }
          : {
              kind: 'text',
              text: char,
              marks: own,
              ...(unit.href && { href: unit.href }),
              ...(unit.named && { named: true }),
            }
      )
    }
  }
  walk(0, units.length, [])
  return joined(parts)
}

const FENCE = '```'

/** A body as blocks, in order. */
export function parseMessage(body: string): Block[] {
  const lines = body.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string
    if (line.startsWith(FENCE)) {
      // Closed at the end of a line, this one or a later one; never closed, it is only words.
      const first = line.slice(FENCE.length)
      let end = first.length > FENCE.length && first.endsWith(FENCE) ? i : i + 1
      while (end < lines.length && !lines[end]?.endsWith(FENCE)) end++
      if (end < lines.length) {
        const text = [first, ...lines.slice(i + 1, end + 1)].join('\n').slice(0, -FENCE.length)
        blocks.push({ kind: 'code', text: text.replace(/^\n/, '').replace(/\n$/, '') })
        i = end
        continue
      }
    }
    const last = blocks.at(-1)
    const quote = /^>(?: (.*))?$/.exec(line)
    const bullet = /^[-•*] (.*)$/.exec(line)
    const number = /^(\d{1,3})\. (.*)$/.exec(line)
    if (quote) {
      const content = parseLine(quote[1] ?? '')
      if (last?.kind === 'quote') last.lines.push(content)
      else blocks.push({ kind: 'quote', lines: [content] })
    } else if (bullet) {
      const content = parseLine(bullet[1] ?? '')
      if (last?.kind === 'bullets') last.items.push(content)
      else blocks.push({ kind: 'bullets', items: [content] })
    } else if (number) {
      const content = parseLine(number[2] ?? '')
      const start = Number(number[1])
      // Numbers are shown as they were written: one out of turn starts a list of its own.
      if (last?.kind === 'numbers' && last.start + last.items.length === start)
        last.items.push(content)
      else blocks.push({ kind: 'numbers', start, items: [content] })
    } else blocks.push({ kind: 'line', content: parseLine(line) })
  }
  return blocks
}

// ---- Writing ------------------------------------------------------------------------------------

interface Written extends Unit {
  marks: Mark[]
  /** The words from here on would be read as a link. */
  bracket?: boolean
}

export const tokenOf = (mention: Mention) =>
  mention.kind === 'person'
    ? personMention(mention.userId)
    : mention.kind === 'channel'
      ? CHANNEL_MENTION
      : `<@${mention.kind}>`

/** Takes each mark off the characters it cannot be written round: spaces at its ends, part of a word. */
function writable(units: Written[]) {
  // Code first: its signs are what stand beside the words around it.
  for (const mark of ['code', 'bold', 'italic', 'strike'] as const) {
    for (let from = 0; from < units.length; from++) {
      if (!units[from]?.marks.includes(mark)) continue
      let to = from
      while (units[to + 1]?.marks.includes(mark)) to++
      const off = (i: number) => {
        const unit = units[i] as Written
        unit.marks = unit.marks.filter(one => one !== mark)
      }
      let [start, end] = [from, to]
      while (start <= end && isSpace(units[start])) off(start++)
      while (end >= start && isSpace(units[end])) off(end--)
      const inside = units.slice(start, end + 1)
      const unwritable =
        isWord(units[start - 1]) ||
        isWord(units[end + 1]) ||
        (mark === 'code' && inside.some(unit => unit.mention || unit.named || unit.char === '`'))
      if (unwritable) for (let i = start; i <= end; i++) off(i)
      else if (mark === 'code') for (const unit of inside) unit.code = true
      from = to
    }
  }
}

/** Marks open and close around the characters; one that ends inside another is cut in two. */
function written(units: readonly Written[], escapeAll: boolean): string {
  let line = ''
  const open: Mark[] = []
  const reach = (from: number, mark: Mark) => {
    let to = from
    while (units[to]?.marks.includes(mark)) to++
    return to
  }
  /** The words of the link being written. */
  let link = ''
  units.forEach((unit, i) => {
    const goes = open.findIndex(mark => !unit.marks.includes(mark))
    if (goes >= 0) for (const mark of open.splice(goes).reverse()) line += SIGN[mark]
    // Never on a space, where a mark cut in two could begin again.
    const comes = isSpace(unit) ? [] : unit.marks.filter(mark => !open.includes(mark))
    // The one that lasts longest outermost, and code always inside.
    comes.sort((a, b) =>
      a === 'code'
        ? 1
        : b === 'code'
          ? -1
          : reach(i, b) - reach(i, a) || MARKS.indexOf(a) - MARKS.indexOf(b)
    )
    for (const mark of comes) line += SIGN[mark]
    open.push(...comes)

    if (unit.named) {
      link += unit.char
      const next = units[i + 1]
      if (next?.named && next.href === unit.href && sameMarks(next.marks, unit.marks)) return
      line += writeNamedLink(link, unit.href as string)
      link = ''
    } else if (unit.mention) line += tokenOf(unit.mention)
    else if (unit.marks.includes('code')) line += unit.char
    else
      line +=
        unit.bracket || (escapeAll ? /[*_~`\\]/.test(unit.char) : needsEscape(units, i))
          ? `\\${unit.char}`
          : unit.char
  })
  for (const mark of open.reverse()) line += SIGN[mark]
  return line
}

function needsEscape(units: readonly Written[], i: number): boolean {
  const unit = units[i] as Written
  if (unit.href) return false
  const [before, after] = [units[i - 1], units[i + 1]]
  const edge = !after || !sameMarks(after.marks, unit.marks)
  if (unit.char === '\\')
    return edge || !!after.mention || !!after.named || !!after.bracket || ESCAPABLE.test(after.char)
  if (!/[*_~`]/.test(unit.char)) return false
  if (edge || !before || !sameMarks(before.marks, unit.marks)) return true
  return !((isWord(before) && isWord(after)) || (isSpace(before) && isSpace(after)))
}

/** So that a line of words is not read as a list or a quote. */
export const guarded = (line: string) =>
  line.replace(/^(?=(?:>(?: |$)|[-•*] ))/, '\\').replace(/^(\d{1,3})(?=\. )/, '$1\\')

/** One line written with marks. The words always come back as they are; a mark that cannot be written is dropped. */
export function writeLine(content: readonly Inline[]): string {
  const chars: Written[] = joined(content).flatMap((part): Written[] =>
    part.kind === 'text'
      ? lettersOf(part)
      : [{ char: '', mention: mentionOf(part), marks: part.marks.filter(mark => mark !== 'code') }]
  )
  // Which characters are in an address, as the reader will find them.
  let at = 0
  for (const part of splitLinks(
    chars.map(unit => (unit.mention || unit.named ? '\ufffc' : unit.char)).join('')
  ))
    for (const _ of part.text) {
      const unit = chars[at++]
      if (unit && !unit.named && part.href) unit.href = part.href
    }
  // One bracket escaped lets the one before it begin the link, so each is asked without the others. No link
  // goes on past a mention or another link.
  const alone = chars
    .map(unit => (unit.mention || unit.named ? ']' : unit.char === '[' ? '\ufffc' : unit.char))
    .join('')
  let place = 0
  for (const unit of chars) {
    if (unit.char === '[' && !unit.named && namedLinkAt(`[${alone.slice(place + 1)}`, 0))
      unit.bracket = true
    place += unit.mention || unit.named ? 1 : unit.char.length
  }
  const words = wordsOf(content)
  for (const marks of [MARKS, ['bold', 'code'], ['code'], []])
    for (const escapeAll of [false, true]) {
      const units = chars.map(unit => ({
        ...unit,
        marks: unit.marks.filter(mark => (marks as Mark[]).includes(mark)),
      }))
      writable(units)
      const line = written(units, escapeAll)
      if (wordsOf(parseLine(line)) === words && sameLook(parseLine(line), units)) return line
    }
  return chars.map(unit => (unit.mention ? tokenOf(unit.mention) : unit.char)).join('')
}

/** A link that cannot be written is only its words, and one whose words are the address needs no name. */
function lettersOf(part: Extract<Inline, { kind: 'text' }>): Written[] {
  const href = part.named && part.href && part.text !== part.href ? linkAddress(part.href) : null
  const link = href && mayName(part.text, href) ? { href, named: true } : {}
  const marks = link.named ? part.marks.filter(mark => mark !== 'code') : part.marks
  return [...part.text].map(char => ({ char, marks: [...marks], ...link }))
}

export const mentionOf = (part: Exclude<Inline, { kind: 'text' }>): Mention =>
  part.kind === 'person' ? { kind: 'person', userId: part.userId } : { kind: part.kind }

const wordsOf = (content: readonly Inline[]) =>
  content.map(part => (part.kind === 'text' ? part.text : tokenOf(mentionOf(part)))).join('')

/** The line reads back with the marks it was written with. */
function sameLook(content: readonly Inline[], units: readonly Written[]) {
  const back = content.flatMap(part =>
    part.kind === 'text'
      ? [...part.text].map(() => ({ marks: part.marks, link: part.named && part.href }))
      : [{ marks: part.marks, link: undefined }]
  )
  return units.every(
    (unit, i) =>
      back[i]?.link === (unit.named && unit.href) &&
      (isSpace(unit) || sameMarks(unit.marks, back[i]?.marks ?? []))
  )
}

/** The body of a message. `parseMessage` reads it back as the same blocks. */
export function writeMessage(blocks: readonly Block[]): string {
  return blocks
    .flatMap(block => {
      switch (block.kind) {
        case 'line':
          return guarded(writeLine(block.content))
        case 'quote':
          return block.lines.map(line => `> ${writeLine(line)}`)
        case 'bullets':
          return block.items.map(item => `- ${writeLine(item)}`)
        case 'numbers':
          return block.items.map((item, i) => `${block.start + i}. ${writeLine(item)}`)
        case 'code':
          // A line of the code that would end it gets a space, which nobody sees.
          return [FENCE, block.text.replace(/```$/gm, '``` '), FENCE]
      }
      return []
    })
    .join('\n')
}

/** The addresses a body links to, each once and in order. What is written as code links nowhere. */
export function linksOf(body: string): string[] {
  if (!/https?:\/\/|www\./i.test(body)) return []
  const lines = parseMessage(body).flatMap(block =>
    block.kind === 'line'
      ? [block.content]
      : block.kind === 'quote'
        ? block.lines
        : block.kind === 'code'
          ? []
          : block.items
  )
  const links = lines.flat().flatMap(part => (part.kind === 'text' && part.href) || [])
  return [...new Set(links)]
}

/** The same message, each link with words of its own written out: `words (address)`. */
export function withoutNamedLinks(body: string): string {
  let found = false
  const open = (content: readonly Inline[]): Inline[] =>
    content.flatMap((part): Inline[] => {
      if (part.kind !== 'text' || !part.named) return [part]
      found = true
      return [{ kind: 'text', text: `${part.text} (${part.href})`, marks: part.marks }]
    })
  const blocks = parseMessage(body).map((block): Block => {
    switch (block.kind) {
      case 'line':
        return { ...block, content: open(block.content) }
      case 'quote':
        return { ...block, lines: block.lines.map(open) }
      case 'code':
        return block
      default:
        return { ...block, items: block.items.map(open) }
    }
  })
  return found ? writeMessage(blocks) : body
}

// ---- As words ------------------------------------------------------------------------------------

/**
 * A body without its marks, each mention as `label` says it: for lists, search, notifications and Echo.
 * `addresses`: a link with words of its own is followed by where it leads, which its words do not say.
 */
export function plainWords(
  body: string,
  label: (mention: Mention) => string,
  addresses = false
): string {
  const say = (content: readonly Inline[]) =>
    content
      .map(part =>
        part.kind !== 'text'
          ? label(mentionOf(part))
          : addresses && part.named
            ? `${part.text} (${part.href})`
            : part.text
      )
      .join('')
  // Tokens in a block of code were never cut out of it.
  const sayCode = (text: string) =>
    splitMentions(text)
      .map(part => (part.kind === 'text' ? part.text : label(part)))
      .join('')
  return parseMessage(body)
    .flatMap(block => {
      switch (block.kind) {
        case 'line':
          return say(block.content)
        case 'quote':
          return block.lines.map(say)
        case 'bullets':
          return block.items.map(item => `• ${say(item)}`)
        case 'numbers':
          return block.items.map((item, i) => `${block.start + i}. ${say(item)}`)
        case 'code':
          return sayCode(block.text)
      }
      return []
    })
    .join('\n')
}

/** `@Name`, `@channel` or `@Echo`. */
export const labelOf = (names: readonly Named[]) => (mention: Mention) =>
  mention.kind === 'person'
    ? mentionLabel(names, mention.userId)
    : `@${mention.kind === 'echo' ? ECHO_NAME : mention.kind}`

/** A message's text as it reads: names in place of tokens, and no marks. */
export const plainText = (body: string, names: readonly Named[], addresses = false) =>
  plainWords(body, labelOf(names), addresses)
