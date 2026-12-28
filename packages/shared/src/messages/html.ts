/**
 * A message as the phone's box holds it: the HTML of `react-native-enriched-html`, and back. What stands in
 * the box without formatting is read as it would be in a message, so marks typed there still count, and one
 * that is only a sign is shown with its `\`. Tags that a message has no words for are dropped, their text
 * kept. Pure.
 */
import { ECHO_MENTION } from '../at-echo/index'
import type { Named } from '../mentions/draft'
import { splitMentions } from '../mentions/index'
import {
  guarded,
  type Inline,
  labelOf,
  type Mark,
  type Mention,
  mentionOf,
  parseLine,
  parseMessage,
  sameMarks,
  tokenOf,
  writeLine,
  writeMessage,
} from './format'

const TAG: Record<Mark, string> = { bold: 'b', italic: 'i', strike: 's', code: 'code' }
const MARK: Record<string, Mark> = {
  b: 'bold',
  strong: 'bold',
  i: 'italic',
  em: 'italic',
  s: 'strike',
  strike: 'strike',
  del: 'strike',
  code: 'code',
}
/** What an emoji put in from the list is, to the box: it takes text at the caret only as a mention. */
export const EMOJI_INDICATOR = ':'

// ---- To the box ---------------------------------------------------------------------------------

const escaped = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    // Android takes several spaces for one, and drops those at an edge.
    .replace(/^ | $| (?= )/g, '&nbsp;')

/** Neighbours with the same marks, as text with tokens for the mentions. */
interface Run {
  marks: Mark[]
  source: string
  /** Has a link with words of its own, which the box holds as it is written: so all of it is. */
  written?: boolean
}
function runsOf(content: readonly Inline[]): Run[] {
  const runs: Inline[][] = []
  for (const part of content) {
    const last = runs.at(-1)
    if (last?.[0] && sameMarks(last[0].marks, part.marks)) last.push(part)
    else runs.push([part])
  }
  return runs.map(parts => {
    const marks = [...(parts[0]?.marks ?? [])]
    if (parts.some(part => part.kind === 'text' && part.named))
      return {
        marks,
        source: writeLine(parts.map(part => ({ ...part, marks: [] }))),
        written: true,
      }
    const source = parts.map(part => (part.kind === 'text' ? part.text : tokenOf(mentionOf(part))))
    return { marks, source: source.join('') }
  })
}

const isCode = (run: Run | undefined) => run?.marks.includes('code') ?? false

/** Reads back as these very words. */
const isPlain = (source: string) =>
  !source.startsWith('```') &&
  parseLine(source).every(
    part => part.marks.length === 0 && !(part.kind === 'text' && part.named)
  ) &&
  runsOf(parseLine(source)).every(run => run.source === source)

/** The words of a run as they must stand in the box to mean only themselves. */
function shown({ source, written }: Run): string {
  if (written) return source
  if (isPlain(source)) return source
  return writeLine(
    splitMentions(source).map(
      (part): Inline => (part.kind === 'text' ? { ...part, marks: [] } : { ...part, marks: [] })
    )
  )
}

export function htmlOf(body: string, names: readonly Named[]): string {
  const label = labelOf(names)
  const chip = (mention: Mention) => {
    const text = escaped(label(mention))
    const id = mention.kind === 'person' ? mention.userId : mention.kind
    return `<mention text="${text}" indicator="@" id="${id}">${text}</mention>`
  }
  const line = (content: readonly Inline[], first = false) =>
    runsOf(content)
      .map((run, i) => {
        let source = isCode(run) ? run.source : shown(run)
        if (first && i === 0 && run.marks.length === 0) source = guarded(source)
        const words = isCode(run)
          ? escaped(source)
          : splitMentions(source)
              .map(part => (part.kind === 'text' ? escaped(part.text) : chip(part)))
              .join('')
        return run.marks.reduceRight(
          (inner, mark) => `<${TAG[mark]}>${inner}</${TAG[mark]}>`,
          words
        )
      })
      .join('')
  const p = (words: string) => (words ? `<p>${words}</p>` : '<br>')
  const list = (tag: string, items: readonly Inline[][]) =>
    `<${tag}>${items.map(item => `<li>${line(item)}</li>`).join('')}</${tag}>`

  const blocks = parseMessage(body)
  const html = blocks.map((block, i) => {
    switch (block.kind) {
      case 'line':
        return p(line(block.content, true))
      case 'quote':
        return `<blockquote>${block.lines.map(one => `<p>${line(one)}</p>`).join('')}</blockquote>`
      case 'bullets':
        return list('ul', block.items)
      case 'numbers':
        // The box counts from 1 and joins two lists: any other numbers stay as they were typed.
        return block.start === 1 && blocks[i - 1]?.kind !== 'numbers'
          ? list('ol', block.items)
          : block.items.map((item, n) => `<p>${block.start + n}. ${line(item)}</p>`).join('')
      case 'code':
        return `<codeblock>${block.text
          .split('\n')
          .map(one => `<p>${escaped(one)}</p>`)
          .join('')}</codeblock>`
    }
    return ''
  })
  return `<html>${html.join('')}</html>`
}

// ---- From the box -------------------------------------------------------------------------------

type Container = 'p' | 'ul' | 'ol' | 'blockquote' | 'codeblock'
interface Line {
  /** Counts the containers, so that two beside each other stay two. */
  part: number
  in: Container
  content: Inline[]
}

const ENTITY: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
}
const unescaped = (text: string) =>
  text
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (whole, decimal, hex, name) => {
      if (name) return ENTITY[name.toLowerCase()] ?? whole
      const code = decimal ? Number(decimal) : Number.parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/\u00a0/g, ' ')
    // What the box puts in an empty item.
    .replace(/[\u200b\ufeff]/g, '')

const attribute = (attributes: string, name: string) =>
  unescaped(new RegExp(`(?:^|\\s)${name}="([^"]*)"`, 'i').exec(attributes)?.[1] ?? '')

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i
function mentionFrom(attributes: string): Mention | null {
  if (attribute(attributes, 'indicator') === EMOJI_INDICATOR) return null
  const id = attribute(attributes, 'id')
  if (id === 'channel' || id === 'echo') return { kind: id }
  return UUID.test(id) ? { kind: 'person', userId: id } : null
}

const TOKEN = /<(\/?)([a-z][a-z\d]*)((?:"[^"]*"|[^">])*)>|[^<]+|</gi

function linesOf(html: string): Line[] {
  const lines: Line[] = []
  const marks: Mark[] = []
  let part = 0
  let container: Container = 'p'
  let open: Line | null = null
  /** Its own words are the label, which its place in the message says already. */
  let inMention = false
  /** Begun by a line break: empty, it is no line. */
  let broken = false
  const begin = (): Line => {
    broken = false
    open = { part, in: container, content: [] }
    return open
  }
  const end = () => {
    if (open && !(broken && open.content.length === 0)) lines.push(open)
    open = null
  }
  for (const [token, close, name, attributes = ''] of html.matchAll(TOKEN)) {
    const tag = name?.toLowerCase()
    if (!tag) {
      if (inMention) continue
      const text = unescaped(token.replace(/[\r\n]+/g, open ? ' ' : ''))
      if (!text || (!open && !text.trim())) continue
      const line: Line = open ?? begin()
      line.content.push({ kind: 'text', text, marks: container === 'codeblock' ? [] : [...marks] })
    } else if (tag === 'br') {
      if (open) {
        end()
        begin()
        broken = true
      } else {
        begin()
        end()
      }
    } else if (tag === 'p' || tag === 'li' || /^h[1-6]$/.test(tag)) {
      // A paragraph in an item is that item.
      if (close) end()
      else if (!open || (open as Line).content.length > 0) {
        end()
        begin()
      }
    } else if (tag === 'ul' || tag === 'ol' || tag === 'blockquote' || tag === 'codeblock') {
      end()
      part++
      container = close ? 'p' : tag
    } else if (tag === 'mention') {
      inMention = !close
      if (close) continue
      const line: Line = open ?? begin()
      const mention = mentionFrom(attributes)
      line.content.push(
        mention
          ? { ...mention, marks: [...marks] }
          : { kind: 'text', text: attribute(attributes, 'text'), marks: [...marks] }
      )
    } else {
      const mark = MARK[tag]
      if (!mark) continue
      if (!close) marks.push(mark)
      else if (marks.includes(mark)) marks.splice(marks.lastIndexOf(mark), 1)
    }
  }
  end()
  return lines
}

/** The marks typed among the words count as well. */
function read(runs: readonly Run[], echo: boolean): Inline[] {
  return runs.flatMap((run): Inline[] => {
    if (isCode(run)) return [{ kind: 'text', text: run.source, marks: run.marks }]
    const source = echo
      ? run.source.replace(/(^|[\s(])@echo(?=[\s,:])/gi, `$1${ECHO_MENTION}`)
      : run.source
    return parseLine(source).map(part => ({
      ...part,
      marks: [...new Set([...run.marks, ...part.marks])],
    }))
  })
}

const FENCE = '```'

/** The body to send. `echo`: `@echo` typed out and followed on asks Echo here. */
export function bodyOf(html: string, echo = false): string {
  const lines = linesOf(html)
  const body: string[] = []
  /** As it was typed, where nothing of it is formatted. */
  const typed = (line: Line | undefined) => {
    if (line?.in !== 'p') return null
    const [first = { source: '', marks: [] }, ...more] = runsOf(line.content)
    return more.length === 0 && first.marks.length === 0 ? first.source : null
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as Line
    const runs = runsOf(line.content)
    const same = (one: Line | undefined) => one?.part === line.part
    if (line.in === 'codeblock') {
      const from = i
      while (same(lines[i + 1])) i++
      const text = lines.slice(from, i + 1).map(one => runsOf(one.content).map(run => run.source))
      body.push(writeMessage([{ kind: 'code', text: text.map(one => one.join('')).join('\n') }]))
      continue
    }
    if (line.in === 'ul' || line.in === 'blockquote') {
      body.push((line.in === 'ul' ? '- ' : '> ') + writeLine(read(runs, echo)))
      continue
    }
    if (line.in === 'ol') {
      const before = lines.slice(0, i).filter(same).length
      body.push(`${before + 1}. ${writeLine(read(runs, echo))}`)
      continue
    }
    const words = typed(line)
    if (words?.startsWith(FENCE)) {
      const alone = words.length > 2 * FENCE.length && words.endsWith(FENCE)
      let to = alone ? i : i + 1
      while (typed(lines[to]) !== null && !typed(lines[to])?.endsWith(FENCE)) to++
      if (typed(lines[to]) !== null) {
        for (; i < to; i++) body.push(typed(lines[i]) as string)
        body.push(typed(lines[to]) as string)
        continue
      }
    }
    const [first] = runs
    const start = first?.marks.length === 0 ? first.source : ''
    const prefix = start === '>' ? start : (/^(?:[-•*] |> |\d{1,3}\. )/.exec(start)?.[0] ?? '')
    if (first && prefix)
      body.push(
        prefix +
          writeLine(
            read([{ ...first, source: start.slice(prefix.length) }, ...runs.slice(1)], echo)
          )
      )
    else body.push(guarded(writeLine(read(runs, echo))))
  }
  return body.join('\n')
}

/** The people mentioned, by the names they were given: to show until the server has the message. */
export function namesIn(html: string): Named[] {
  return [...html.matchAll(TOKEN)].flatMap(([, close, name, attributes = '']) => {
    if (close || name?.toLowerCase() !== 'mention') return []
    const mention = mentionFrom(attributes)
    return mention?.kind === 'person'
      ? [{ id: mention.userId, name: attribute(attributes, 'text').replace(/^@/, '') }]
      : []
  })
}
