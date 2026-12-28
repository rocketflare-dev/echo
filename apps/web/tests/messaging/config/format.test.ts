/** How a message is formatted: plain text with marks, read and written without losing a word. */
import {
  type Block,
  type Inline,
  type Mark,
  parseLine,
  parseMessage,
  plainText,
  withoutNamedLinks,
  writeLine,
  writeMessage,
} from '@rocketflare/shared/messages/format'
import { linkAddress } from '@rocketflare/shared/messages/links'
import { describe, expect, it } from 'vitest'
import { ANA, awkward } from './awkward'

const NAMES = [{ id: ANA, name: 'Ana Ito' }]
/** `bold(hi) there`: a line as its marks read. */
const look = (line: string) =>
  parseLine(line)
    .map(part => {
      const words = part.kind === 'text' ? part.text : `@${part.kind}`
      return part.marks.reduceRight((inner, mark) => `${mark}(${inner})`, words)
    })
    .join('')

describe('reading marks', () => {
  it.each([
    ['*hi* there', 'bold(hi) there'],
    ['_hi_, ~no~ and `x = 1`', 'italic(hi), strike(no) and code(x = 1)'],
    ['(*a b*)', '(bold(a b))'],
    ['*a _b_*', 'bold(a )bold(italic(b))'],
    [`*<@${ANA}>*`, 'bold(@person)'],
    ['`*a* \\_b` *c*', 'code(*a* \\_b) bold(c)'],
    ['*`x`*', 'bold(code(x))'],
    ['\\*a\\*', '*a*'],
  ])('%s', (line, says) => expect(look(line)).toBe(says))

  it.each([
    'snake_case_name',
    '2*3*4',
    '2 * 3 * 4',
    '__init__',
    '**',
    '*a',
    'a*',
    '~/work ~5',
    'don`t',
    'https://a.test/_x_/*y*',
    'C:\\Users\\ann',
    ':*',
    '-5',
    '#1',
    '>5',
    '* a*',
  ])('leaves %s alone', line => {
    expect(look(line)).toBe(line)
    expect(plainText(line, [])).toBe(line.replace(/^\* /, '• '))
  })

  it('finds an address beside a mark', () => {
    expect(parseLine('*https://a.test*')).toEqual([
      { kind: 'text', text: 'https://a.test', href: 'https://a.test', marks: ['bold'] },
    ])
  })

  it('reads lists, quotes and code by the line', () => {
    const kinds = parseMessage('Hi\n- a\n• b\n1. c\n2. d\n4. e\n> f\n>\n```\n- g\n\n*h*\n```\nbye')
    expect(kinds.map(block => block.kind)).toEqual([
      'line',
      'bullets',
      'numbers',
      'numbers',
      'quote',
      'code',
      'line',
    ])
    expect(kinds[5]).toEqual({ kind: 'code', text: '- g\n\n*h*' })
    expect(parseMessage('```a = 1```')).toEqual([{ kind: 'code', text: 'a = 1' }])
    expect(parseMessage('```\nnever closed').map(block => block.kind)).toEqual(['line', 'line'])
  })
})

describe('a link with words of its own', () => {
  const at = (line: string) =>
    parseLine(line).flatMap(part =>
      part.kind === 'text' && part.named ? [[part.text, part.href, part.marks]] : []
    )
  it.each<[string, unknown[]]>([
    ['see [the notes](https://a.test/x_y_z), ok', [['the notes', 'https://a.test/x_y_z', []]]],
    ['*[a](https://a.test)*', [['a', 'https://a.test', ['bold']]]],
    ['[a \\[1\\]](https://a.test)', [['a [1]', 'https://a.test', []]]],
    ['[w](https://a.test/A_(b))', [['w', 'https://a.test/A_(b)', []]]],
    ['[https://a.test/x](https://a.test/y)', [['https://a.test/x', 'https://a.test/y', []]]],
  ])('%s', (line, links) => expect(at(line)).toEqual(links))

  it.each([
    '[a](javascript:alert(1))',
    '[a](/channels)',
    '[a](data:text/html,x)',
    '[ ](https://a.test)',
    '[a] (https://a.test)',
    '`[a](https://a.test)`',
    '\\[a](https://a.test)',
    // The words are an address, and it is another.
    '[https://bank.test](https://evil.test)',
    '[Go to www.bank.test now](https://evil.test)',
    '[https://a.test@evil.test](https://a.test)',
  ])('%s is none', line => expect(at(line)).toEqual([]))

  it('is said by its words, or with its address where that matters', () => {
    expect(plainText('see [the notes](https://a.test)', [])).toBe('see the notes')
    expect(plainText('see [the notes](https://a.test)', [], true)).toBe(
      'see the notes (https://a.test)'
    )
    expect(withoutNamedLinks('- [*a*](https://a.test)')).toBe('- \\*a\\* (https://a.test)')
    expect(withoutNamedLinks('a \\_ b')).toBe('a \\_ b')
  })

  it('is written so that it reads back, and never leads anywhere unsafe', () => {
    const link = (text: string, href: string, ...marks: Mark[]): Inline => ({
      kind: 'text',
      text,
      href,
      named: true,
      marks,
    })
    const word = (text: string): Inline => ({ kind: 'text', text, marks: [] })
    expect(writeLine([word('a '), link('b [c]', 'https://a.test/x)'), word('.')])).toBe(
      'a [b \\[c\\]](https://a.test/x%29).'
    )
    expect(writeLine([link('b', 'https://a.test', 'bold')])).toBe('*[b](https://a.test)*')
    expect(writeLine([link('b', 'javascript:alert(1)')])).toBe('b')
    expect(writeLine([link('https://bank.test', 'https://evil.test')])).toBe('https://bank.test')
    expect(writeLine([link('https://a.test', 'https://a.test')])).toBe('https://a.test')
    // Typed as words, it stays words.
    for (const words of [
      '[a](https://a.test)',
      '\\[a](https://a.test)',
      'x[_a_](https://a.test)',
    ]) {
      expect(at(writeLine([word(words)]))).toEqual([])
      expect(plainText(writeLine([word(words)]), [])).toBe(words)
    }
  })

  it.each([
    ['example.com/a', 'https://example.com/a'],
    ['http://a.test', 'http://a.test'],
    ['localhost:3000', 'https://localhost:3000'],
    ['https://a.test/(b)', 'https://a.test/(b)'],
    ['https://a.test/)b(', 'https://a.test/%29b%28'],
    ['mailto:a@b.test', null],
    ['javascript:alert(1)', null],
    ['words', null],
    ['two words', null],
    ['', null],
  ])('takes %s for %s', (typed, address) => expect(linkAddress(typed)).toBe(address))
})

it('says a message without its marks', () => {
  expect(plainText(`*Hi* <@${ANA}>\n- _one_\n\`\`\`\nx_y <@channel>\n\`\`\``, NAMES)).toBe(
    'Hi @Ana Ito\n• one\nx_y @channel'
  )
})

describe('writing', () => {
  const text = (words: string, ...marks: Mark[]): Inline => ({ kind: 'text', text: words, marks })
  it.each<[Inline[], string]>([
    [[text('a '), text('b c ', 'bold'), text('d')], 'a *b c* d'],
    [[text('a'), text('b', 'bold')], 'ab'],
    [[text('*a* snake_case 2 * 3')], '\\*a\\* snake_case 2 * 3'],
    [[text('a ', 'bold'), text('b', 'bold', 'italic'), text(' c', 'italic')], '*a _b_* _c_'],
    [[text('a`b', 'code')], 'a`b'],
    [[text('https://a.test/_x_y')], 'https://a.test/_x_y'],
    [[text('¯\\_(ツ)_/¯')], '¯\\\\\\_(ツ)\\_/¯'],
  ])('%j', (content, line) => expect(writeLine(content)).toBe(line))

  it('keeps words that look like a list or a quote as words', () => {
    for (const words of ['- a', '• a', '* a', '1. a', '> a', '>', '```']) {
      const blocks: Block[] = [{ kind: 'line', content: [text(words)] }]
      expect(parseMessage(writeMessage(blocks))).toEqual(blocks)
    }
  })
})

it('gives back every word, and the same look, whatever was written', () => {
  const all: Mark[] = ['bold', 'italic', 'strike', 'code']
  const said = (content: readonly Inline[]) =>
    content.map(part => (part.kind === 'text' ? part.text : `<@${part.kind}>`)).join('')
  // Not where an address was found, nor which marks a space has: neither changes what is read.
  const seenLine = (content: readonly Inline[]) =>
    content.flatMap(part =>
      part.kind === 'text'
        ? [...part.text].map(
            char =>
              (/\s/.test(char) ? char : char + [...part.marks].sort()) +
              (part.named ? part.href : '')
          )
        : [part.kind + [...part.marks].sort()]
    )
  const seen = (blocks: Block[]) =>
    blocks.map(block => {
      if (block.kind === 'line') return ['line', seenLine(block.content)]
      if (block.kind === 'quote') return ['quote', block.lines.map(seenLine)]
      if (block.kind === 'code') return ['code', block.text.replace(/``` $/gm, '```')]
      return [block.kind, 'start' in block && block.start, block.items.map(seenLine)]
    })
  const codeWithTick = (body: string) =>
    body
      .split('\n')
      .some(line =>
        parseLine(line).some(
          part => part.kind === 'text' && part.marks.includes('code') && part.text.includes('`')
        )
      )
  for (let seed = 0; seed < 20_000; seed++) {
    const { next, words } = awkward(seed)
    // From the box: any words under any marks.
    const content = Array.from({ length: 1 + next(4) }, () =>
      text(
        words(5).replaceAll(/<@[^>]+>/g, 'm'),
        all.filter(() => next(3) === 0)
      )
    )
    const line = writeLine(content)
    expect(said(parseLine(line)), JSON.stringify(content)).toBe(said(content))
    expect(seenLine(parseLine(writeLine(parseLine(line)))), line).toEqual(seenLine(parseLine(line)))
    // From an older message: opened in the box and saved again, it looks as it did.
    const body = Array.from({ length: 1 + next(4) }, () => words(7)).join('\n')
    const blocks = parseMessage(body)
    // Code with a ` in it cannot be written anywhere (`writeLine`).
    if (codeWithTick(body)) continue
    expect(seen(parseMessage(writeMessage(blocks))), JSON.stringify(body)).toEqual(seen(blocks))
  }
  function text(words: string, marks: Mark[]): Inline {
    return { kind: 'text', text: words, marks }
  }
})

it('reads the longest message quickly', () => {
  for (const bit of [
    '*a ',
    '`a ',
    '_*~',
    '\\*',
    '[',
    '[\\',
    '\\[',
    '[a](https://a.test',
    '[a](https://a.test) ',
    '```\n',
    'https://a.test/ ',
  ]) {
    const body = bit.repeat(Math.floor(8000 / bit.length))
    const from = performance.now()
    parseMessage(body)
    expect(performance.now() - from, bit).toBeLessThan(200)
  }
})
