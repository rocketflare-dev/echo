/**
 * The Slack-style door (docs/design/apps-that-post.md): what Slack's incoming webhooks take, as Echo's text
 * and card. Pure. Whatever a caller sends, the answer passes `postSchema`:
 *
 * - With `blocks`, Slack treats the top-level `text` as the notification's fallback, so it is shown only where
 *   the blocks hold nothing. With `attachments` alone it stands above the card
 * - A card's limits are kept by moving or cutting, never by refusing. An `http` link cannot be a card's, so it
 *   is written into the text. A card that would be only words, too long for one, is sent as `text`
 * - `channel`, `username`, `icon_*` and `thread_ts` are not read
 * - Every string, list and line is bounded before it is worked on, and nothing recurses: the time taken does
 *   not grow faster than what was sent
 */
import {
  CARD_ACTIONS_MAX,
  CARD_FIELDS_MAX,
  CARD_TEXT_MAX,
  CARD_TITLE_MAX,
  type CardTone,
  cardUrlSchema,
  type NewCard,
} from '@rocketflare/shared/cards/index'
import { plainWords } from '@rocketflare/shared/cards/text'
import {
  guarded,
  type Inline,
  type Mark,
  plainWords as readWords,
  writeLine,
} from '@rocketflare/shared/messages/format'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { linkAddress, mayName, writeNamedLink } from '@rocketflare/shared/messages/links'

export type SlackPost = { text?: string; card?: NewCard }

// ---- Reading what was sent -----------------------------------------------------------------------

export async function slackPayload(request: Request): Promise<unknown> {
  try {
    const body = await request.text()
    // Whatever the content type says: `curl -d` calls JSON a form.
    if (/^\s*[{["]/.test(body)) return JSON.parse(body)
    const payload = new URLSearchParams(body).get('payload')
    return payload === null ? JSON.parse(body) : JSON.parse(payload)
  } catch {
    return undefined
  }
}

type Json = Record<string, unknown>

const STRING_MAX = 16_000
const LIST_MAX = 100
/** Blocks, attachments and elements looked at, all together. */
const ITEMS_MAX = 500
const LINE_MAX = 3000

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const list = (value: unknown): Json[] =>
  Array.isArray(value) ? value.slice(0, LIST_MAX).filter(isObject) : []

/** A string with nothing a database refuses or a reader cannot see. */
const str = (value: unknown): string =>
  typeof value === 'string' || typeof value === 'number'
    ? String(value)
        .slice(0, STRING_MAX)
        .replace(/\r\n?/g, '\n')
        .replace(/[^\P{Cc}\n\t]|\p{Cs}|[\u202a-\u202e\u2066-\u2069]/gu, '')
        .trim()
    : ''

/** No `<@…>` is left, so nobody is reached by writing a token of Echo's. */
const defused = (text: string) => text.replace(/<+@?/g, run => (run.endsWith('@') ? '@' : run))

const oneLine = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}\u200e\u200f]+/gu, ' ').trim()

/** At most `max` long, never through the middle of a character. */
const clip = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1).replace(/\p{Cs}$/u, '')}…`

/** At most `max` long, by leaving off whole lines. */
function cutLines(text: string, max: number): string {
  if (text.length <= max) return text
  // Room for the sign that there was more, and for the end of a block of code.
  const room = max - 6
  const end = text.lastIndexOf('\n', room)
  const space = text.lastIndexOf(' ', room)
  const at = end > 0 ? end : space > 0 ? space : room
  const kept = text.slice(0, at).replace(/\p{Cs}$/u, '')
  const open = (kept.match(/```/g)?.length ?? 0) % 2 === 1
  return `${kept}${open ? '\n```' : ''}\n…`
}

// ---- Slack's marks -------------------------------------------------------------------------------

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>' }
const decode = (text: string) => text.replace(/&(?:amp|lt|gt);/g, entity => ENTITIES[entity] ?? '')

const isHttp = (url: string) => /^https?:\/\//i.test(url)

/** Words and where they lead, as a message writes it. */
function linked(words: string, url: string): string {
  const said = oneLine(words)
  if (/^mailto:/i.test(url)) {
    const address = url.slice('mailto:'.length)
    return said && said !== address ? `${said} (${address})` : address
  }
  const href = isHttp(url) ? linkAddress(url) : null
  if (!href) return said && said !== url ? `${said} (${url})` : url
  if (!said || said === url) return href
  return mayName(said, href) ? writeNamedLink(said, href) : `${said} (${href})`
}

/** What stands between `<` and `>`. */
function token(inside: string): string {
  const bar = inside.indexOf('|')
  const target = decode(bar < 0 ? inside : inside.slice(0, bar))
  const label = bar < 0 ? '' : decode(inside.slice(bar + 1))
  if (/^(?:https?:\/\/|mailto:|tel:|slack:)/i.test(target))
    return linked(label.replace(/^([*_~`])(.+)\1$/, '$2'), target)
  if (/^!(?:channel|here|everyone)(?:\^|$)/.test(target)) return `@${target.slice(1).split('^')[0]}`
  if (target.startsWith('!date^')) return label || 'a date'
  if (target.startsWith('!subteam^')) return label || '@group'
  if (target.startsWith('@')) return label ? `@${label.replace(/^@/, '')}` : '@someone'
  if (target.startsWith('#')) return label ? `#${label.replace(/^#/, '')}` : '#channel'
  return `<${decode(inside)}>`
}

const unmarked = (text: string) => {
  let out = ''
  let from = 0
  for (const match of text.matchAll(/<([^<>\n]*)>/g)) {
    out += decode(text.slice(from, match.index)) + token(match[1] ?? '')
    from = match.index + match[0].length
  }
  return out + decode(text.slice(from))
}

/** Slack's mrkdwn as Echo's marks, which are mostly the same. A block of code gets lines of its own. */
function marked(mrkdwn: string): string {
  const parts = mrkdwn.split('```')
  // An odd fence with no partner is only words.
  const code = (i: number) => i > 0 && i % 2 === 1 && i < parts.length - 1
  let out = ''
  parts.forEach((part, i) => {
    if (code(i)) {
      const inside = unmarked(part).replace(/^\n|\n$/g, '')
      out += `${out && !out.endsWith('\n') ? '\n' : ''}\`\`\`\n${inside}\n\`\`\``
    } else {
      const words = unmarked(part)
      if (i > 0 && !code(i - 1)) out += '```'
      else if (i > 0 && words && !words.startsWith('\n')) out += '\n'
      // What follows a block begins its own line, so the space before it goes.
      out += code(i - 1) ? words.trimStart() : words
    }
  })
  return defused(out)
}

/** Slack's mrkdwn as the words a reader sees, a link followed by its address. */
const bare = (mrkdwn: string) => readWords(marked(clip(mrkdwn, 1000)), () => '', true)

/** A `plain_text` or `mrkdwn` object, or the string an older field holds. */
function textOf(value: unknown): { raw: string; plain: boolean } {
  if (!isObject(value)) return { raw: str(value), plain: false }
  return { raw: str(value.text), plain: value.type === 'plain_text' }
}

/** Such a text with Echo's marks. */
function words(value: unknown): string {
  const { raw, plain } = textOf(value)
  if (!plain) return marked(raw)
  return raw
    .split('\n')
    .slice(0, LIST_MAX)
    .map(line => plainWords(clip(decode(line), LINE_MAX)))
    .join('\n')
}

/** Such a text as it is shown where no mark is read. */
function shown(value: unknown): string {
  const { raw, plain } = textOf(value)
  return oneLine(plain ? decode(raw) : bare(raw))
}

const httpsUrl = (url: string) =>
  url && !/[\s<>]/.test(url) && cardUrlSchema.safeParse(url).success ? url : undefined

// ---- What is gathered ----------------------------------------------------------------------------

/** Those a Slack colour can mean. */
type SlackTone = Exclude<CardTone, 'info' | 'done'>
const TONES: Record<string, SlackTone> = { good: 'good', warning: 'warning', danger: 'bad' }
const TONE_WORDS = { good: 'OK', warning: 'Warning', bad: 'Problem' } as const
const WORST: SlackTone[] = ['neutral', 'good', 'warning', 'bad']

/** A colour as the nearest tone, by its hue; a grey, blue or purple says nothing. */
function toneOf(colour: string): SlackTone {
  const named = TONES[colour.toLowerCase()]
  if (named) return named
  const hex = /^#?([\da-f]{3}|[\da-f]{6})$/i.exec(colour)?.[1]
  if (!hex) return 'neutral'
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex
  const [r, g, b] = [0, 2, 4].map(at => Number.parseInt(full.slice(at, at + 2), 16)) as [
    number,
    number,
    number,
  ]
  const max = Math.max(r, g, b)
  const spread = max - Math.min(r, g, b)
  if (!max || spread / max < 0.25) return 'neutral'
  const sixth =
    max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4
  const hue = (sixth * 60 + 360) % 360
  if (hue < 20 || hue >= 330) return 'bad'
  if (hue < 70) return 'warning'
  return hue < 170 ? 'good' : 'neutral'
}

type Field = NonNullable<NewCard['fields']>[number]
type Action = NonNullable<NewCard['actions']>[number]

class Gathered {
  title?: string
  url?: string
  tone: SlackTone = 'neutral'
  lines: string[] = []
  fields: Field[] = []
  actions: Action[] = []
  private length = 0
  private items = ITEMS_MAX

  /** False once enough has been looked at. */
  take() {
    return this.items-- > 0 && this.length <= MESSAGE_BODY_MAX
  }

  add(text: string) {
    if (!text || this.length > MESSAGE_BODY_MAX) return
    this.lines.push(text)
    this.length += text.length + 1
  }

  gap() {
    if (this.lines.length && this.lines.at(-1) !== '') this.lines.push('')
  }

  /** The first title is the card's; a later one is a line of its own, in bold. */
  heading(value: unknown, link: unknown) {
    const title = shown(value)
    const url = str(link)
    if (!title) return
    if (this.title === undefined) {
      this.title = clip(title, CARD_TITLE_MAX)
      this.url = httpsUrl(url)
      if (url && !this.url) this.add(linked('', url))
    } else
      this.add(
        url
          ? linked(clip(title, LINE_MAX), url)
          : guarded(writeLine([{ kind: 'text', text: clip(title, LINE_MAX), marks: ['bold'] }]))
      )
  }

  field(name: string, value: string, url?: string) {
    const [called, said] = [oneLine(name), oneLine(value)]
    if (!called || !said) return this.add(plainWords(clip(called || said, LINE_MAX)))
    const address = url ? httpsUrl(url) : undefined
    const fits = called.length <= 80 && said.length <= 500 && (!url || !!address)
    if (fits && this.fields.length < CARD_FIELDS_MAX)
      return this.fields.push({ name: called, value: said, ...(address && { url: address }) })
    const what = clip(said, LINE_MAX)
    this.add(`${plainWords(clip(called, 200))}: ${url ? linked(what, url) : plainWords(what)}`)
  }

  button(value: unknown, link: unknown) {
    const url = str(link)
    if (!url) return
    const label = shown(value) || 'Open'
    const address = httpsUrl(url)
    if (address && this.actions.length < CARD_ACTIONS_MAX)
      this.actions.push({ label: clip(label, 60), url: address })
    else this.add(`${plainWords(clip(label, 200))}: ${linked('', url)}`)
  }

  picture(value: unknown, link: unknown, otherwise: string) {
    const label = shown(value) || otherwise
    const url = str(link)
    this.add(url ? linked(clip(label, 500), url) : plainWords(clip(label, 500)))
  }

  get empty() {
    return !this.title && !this.lines.length && !this.fields.length && !this.actions.length
  }
}

// ---- Blocks --------------------------------------------------------------------------------------

/** A section's field, which holds its name and its value in one text. */
function sectionField(out: Gathered, value: unknown) {
  const { raw, plain } = textOf(value)
  if (!raw) return
  const newline = raw.indexOf('\n')
  const pair =
    newline > 0
      ? [raw.slice(0, newline), raw.slice(newline + 1)]
      : (
          /^\*([^*\n]{1,80}?):?\*:?[ \t]*(\S.*)$/.exec(raw) ??
          /^([^:<*\n]{1,80}):[ \t]+(\S.*)$/.exec(raw)
        )?.slice(1, 3)
  if (!pair) return out.add(words(value))
  const [name = '', said = ''] = pair.map(part => part.trim())
  const read = (text: string) => (plain ? decode(text) : bare(text))
  const only = plain ? null : /^<(https?:\/\/[^<>|\n]+)\|([^<>\n]+)>$/i.exec(said)
  const called = read(name).replace(/:$/, '')
  if (only) out.field(called, decode(only[2] ?? ''), decode(only[1] ?? ''))
  else out.field(called, read(said))
}

/** One run of a `rich_text` block, as one or more parts of a line. */
function richPart(element: Json): Inline {
  const style = isObject(element.style) ? element.style : {}
  const marks = (['bold', 'italic', 'strike', 'code'] as const).filter(
    (m: Mark) => style[m] === true
  )
  const say = (text: string): Inline => ({ kind: 'text', text, marks: [...marks] })
  // Line breaks count here, so the ends are not trimmed away.
  const raw =
    typeof element.text === 'string' ? str(`.${element.text.slice(0, LINE_MAX)}.`).slice(1, -1) : ''
  switch (element.type) {
    case 'link': {
      const url = str(element.url)
      const href = isHttp(url) ? linkAddress(url) : null
      const said = oneLine(raw)
      if (href && said && mayName(said, href)) return { ...say(said), href, named: true } as Inline
      return say(said && said !== url ? `${said} (${url})` : url)
    }
    case 'emoji':
      return say(str(element.name) ? `:${str(element.name)}:` : '')
    case 'user':
      return say('@someone')
    case 'usergroup':
      return say('@group')
    case 'channel':
      return say('#channel')
    case 'broadcast':
      return say(`@${str(element.range) || 'channel'}`)
    case 'date':
      return say(str(element.fallback) || 'a date')
    default:
      return say(raw)
  }
}

/** The runs of one section, as lines written with marks. */
function richLines(out: Gathered, elements: unknown): string[] {
  const lines: Inline[][] = [[]]
  let room = LINE_MAX
  for (const element of list(elements)) {
    if (!out.take()) break
    const part = richPart(element)
    if (part.kind !== 'text') continue
    part.text.split('\n').forEach((piece, i) => {
      if (i > 0) {
        lines.push([])
        room = LINE_MAX
      }
      const text = clip(piece, Math.max(room, 1))
      if (!text || room <= 0) return
      room -= text.length
      lines.at(-1)?.push({ ...part, text })
    })
  }
  const written = lines.slice(0, LIST_MAX).map(line => guarded(writeLine(line)))
  while (written.length && !written.at(-1)) written.pop()
  return written
}

function richText(out: Gathered, block: Json) {
  for (const part of list(block.elements)) {
    if (!out.take()) return
    if (part.type === 'rich_text_list') {
      list(part.elements).forEach((item, i) => {
        if (!out.take()) return
        const sign = part.style === 'ordered' ? `${i + 1}.` : '-'
        out.add(`${sign} ${richLines(out, item.elements).join(' ')}`)
      })
    } else if (part.type === 'rich_text_preformatted') {
      const code = list(part.elements)
        .map(element => str(element.text ?? element.url))
        .join('\n')
      if (code) out.add(`\`\`\`\n${code}\n\`\`\``)
    } else {
      const lines = richLines(out, part.elements)
      const quote = part.type === 'rich_text_quote'
      out.add(lines.map(line => (quote ? `> ${line}` : line)).join('\n'))
    }
  }
}

function readBlock(out: Gathered, block: Json) {
  switch (block.type) {
    case 'header':
      return out.heading(block.text, '')
    case 'divider':
      return out.gap()
    case 'section': {
      out.add(words(block.text))
      if (Array.isArray(block.fields))
        for (const field of block.fields.slice(0, LIST_MAX))
          if (out.take()) sectionField(out, field)
      const beside = block.accessory
      if (isObject(beside) && beside.type === 'button') out.button(beside.text, beside.url)
      return
    }
    case 'context': {
      const said: string[] = []
      for (const element of list(block.elements)) {
        if (!out.take()) break
        if (element.type !== 'image') said.push(words(element))
      }
      return out.add(said.filter(Boolean).join(' · '))
    }
    case 'actions':
      for (const element of list(block.elements))
        if (out.take() && element.type === 'button') out.button(element.text, element.url)
      return
    case 'rich_text':
      return richText(out, block)
    case 'image':
      return out.picture(
        block.title ?? block.alt_text,
        block.image_url,
        str(block.alt_text) || 'Image'
      )
    case 'video':
      return out.picture(block.title, block.title_url ?? block.video_url, 'Video')
    case 'markdown':
      return out.add(defused(str(block.text)))
    default:
      return out.add(words(block.text))
  }
}

function readAttachment(out: Gathered, attachment: Json) {
  const tone = toneOf(str(attachment.color))
  const before = [out.title, out.lines.length, out.fields.length, out.actions.length].join()
  out.gap()
  const start = out.lines.length
  out.add(words(attachment.pretext))
  for (const block of list(attachment.blocks)) if (out.take()) readBlock(out, block)
  out.add(words(attachment.author_name))
  out.heading(attachment.title, attachment.title_link)
  out.add(words(attachment.text))
  for (const field of list(attachment.fields)) {
    if (!out.take()) break
    const value = str(field.value)
    const only = /^<(https?:\/\/[^<>|\n]+)\|([^<>\n]+)>$/i.exec(value)
    const name = bare(str(field.title)).replace(/:$/, '')
    if (!name) out.add(marked(value))
    else if (only) out.field(name, decode(only[2] ?? ''), decode(only[1] ?? ''))
    else out.field(name, bare(value))
  }
  for (const action of list(attachment.actions)) if (out.take()) out.button(action.text, action.url)
  if (str(attachment.image_url)) out.picture(undefined, attachment.image_url, 'Image')
  out.add(words(attachment.footer))
  if (
    out.lines.length === start &&
    before === [out.title, start, out.fields.length, out.actions.length].join()
  )
    out.add(words(attachment.fallback))
  // A colour with nothing under it says nothing.
  const added =
    before !== [out.title, out.lines.length, out.fields.length, out.actions.length].join()
  if (added && WORST.indexOf(tone) > WORST.indexOf(out.tone)) out.tone = tone
}

// ---- The post ------------------------------------------------------------------------------------

const asText = (text: string): SlackPost | 'no_text' => {
  const cut = cutLines(defused(text).trim(), MESSAGE_BODY_MAX).trim()
  return cut ? { text: cut } : 'no_text'
}

export function readSlack(payload: unknown): SlackPost | 'no_text' | 'invalid_payload' {
  if (!isObject(payload)) return 'invalid_payload'
  const blocks = list(payload.blocks)
  const top = marked(str(payload.text))
  const out = new Gathered()
  for (const block of blocks) if (out.take()) readBlock(out, block)
  const fromBlocks = !out.empty
  for (const attachment of list(payload.attachments))
    if (out.take()) readAttachment(out, attachment)
  if (out.empty) return asText(top)

  // With blocks that show something, the top-level text is only what a notification says.
  const above = fromBlocks ? '' : top
  let text = defused(out.lines.join('\n')).trim()
  let actions = out.actions
  if (!out.title && !text && !out.fields.length) {
    // Buttons alone make no card.
    text = actions.map(action => `${plainWords(action.label)}: ${action.url}`).join('\n')
    actions = []
  }
  const plain = !out.title && !out.fields.length && !actions.length && out.tone === 'neutral'
  if (plain && text.length > CARD_TEXT_MAX) return asText(above ? `${above}\n${text}` : text)

  const card: NewCard = {
    ...(out.title && { title: defused(out.title) }),
    ...(out.url && { url: out.url }),
    ...(text && { text: cutLines(text, CARD_TEXT_MAX).trim() }),
    ...(out.tone !== 'neutral' && {
      status: { label: TONE_WORDS[out.tone], tone: out.tone },
    }),
    ...(out.fields.length && {
      fields: out.fields.map(f => ({ ...f, name: defused(f.name), value: defused(f.value) })),
    }),
    ...(actions.length && { actions: actions.map(a => ({ ...a, label: defused(a.label) })) }),
  }
  const over = cutLines(above, MESSAGE_BODY_MAX).trim()
  return { ...(over && { text: over }), card }
}
