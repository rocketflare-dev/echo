/** The Markdown a model writes, as blocks to draw. Not a full parser: what it misses stays text. */

export interface Span {
  text: string
  bold?: true
  italic?: true
  code?: true
  href?: string
}

export type Block =
  | { type: 'heading' | 'paragraph' | 'quote'; spans: Span[] }
  | { type: 'item'; marker: string; depth: number; spans: Span[] }
  | { type: 'code'; text: string }
  | { type: 'table'; rows: Span[][][] }
  | { type: 'rule' }

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/
const FENCE = /^\s*(```|~~~)/
const TABLE_RULE = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/

export function parseMarkdown(source: string): Block[] {
  const lines = source.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let open: string[] = []
  const close = () => {
    if (open.length > 0) blocks.push({ type: 'paragraph', spans: parseInline(open.join('\n')) })
    open = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as string
    const fence = FENCE.exec(line)?.[1]
    if (fence) {
      close()
      const code: string[] = []
      // A fence still streaming in has no end yet.
      for (i++; i < lines.length && !lines[i]?.trim().startsWith(fence); i++) {
        code.push(lines[i] as string)
      }
      blocks.push({ type: 'code', text: code.join('\n') })
      continue
    }
    if (line.includes('|') && lines[i + 1]?.includes('-') && TABLE_RULE.test(lines[i + 1] ?? '')) {
      close()
      const rows = [cells(line)]
      for (i += 2; i < lines.length && lines[i]?.includes('|'); i++) {
        rows.push(cells(lines[i] as string))
      }
      i--
      blocks.push({ type: 'table', rows })
      continue
    }
    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(line)
    const quote = /^\s{0,3}>\s?(.*)$/.exec(line)
    const item = ITEM.exec(line)
    if (!line.trim()) close()
    else if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      close()
      blocks.push({ type: 'rule' })
    } else if (heading) {
      close()
      blocks.push({ type: 'heading', spans: parseInline(heading[1] as string) })
    } else if (quote) {
      close()
      blocks.push({ type: 'quote', spans: parseInline(quote[1] as string) })
    } else if (item) {
      close()
      const [, indent = '', marker = '', text = ''] = item
      blocks.push({
        type: 'item',
        marker: /\d/.test(marker) ? marker : '•',
        depth: Math.min(3, Math.floor(indent.replaceAll('\t', '  ').length / 2)),
        spans: parseInline(text),
      })
    } else open.push(line.trim())
  }
  close()
  return blocks
}

const cells = (line: string): Span[][] =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map(cell => parseInline(cell.trim()))

const INLINE =
  /`([^`]+)`|\*\*([^*]+(?:\*[^*]+\*[^*]*)*)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|(?<!\w)_([^_\s][^_]*)_(?!\w)|!?\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)|(https?:\/\/[^\s<>)]*[^\s<>).,;:!?])/g

export function parseInline(text: string, style: Omit<Span, 'text'> = {}): Span[] {
  const spans: Span[] = []
  let from = 0
  for (const m of text.matchAll(INLINE)) {
    if (m.index > from) spans.push({ ...style, text: text.slice(from, m.index) })
    from = m.index + m[0].length
    const [, code, bold, bold2, italic, italic2, label, href, bare] = m
    if (code !== undefined) spans.push({ ...style, code: true, text: code })
    else if (bold ?? bold2)
      spans.push(...parseInline((bold ?? bold2) as string, { ...style, bold: true }))
    else if (italic ?? italic2)
      spans.push(...parseInline((italic ?? italic2) as string, { ...style, italic: true }))
    else if (href)
      spans.push(...parseInline(label || href, { ...style, href }).map(s => ({ ...s, href })))
    else if (bare) spans.push({ ...style, href: style.href ?? bare, text: bare })
  }
  if (from < text.length) spans.push({ ...style, text: text.slice(from) })
  return spans
}
