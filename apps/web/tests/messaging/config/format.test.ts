/** How a message is formatted: plain text with marks, read and written without losing a word. */
import {
  type Block,
  type Inline,
  type Mark,
  parseLine,
  parseMessage,
  plainText,
  writeLine,
  writeMessage,
} from '@rocketflare/shared/messages/format'
import { describe, expect, it } from 'vitest'

const ANA = '00000000-0000-4000-8000-000000000001'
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

/** Awkward input, the same each run. */
function awkward(seed: number) {
  let state = seed + 1
  const next = (below: number) => {
    state = (state * 48271) % 2147483647
    return state % below
  }
  const bits = [
    '*',
    '_',
    '~',
    '`',
    '\\',
    ' ',
    ' ',
    'a',
    'b1',
    '.',
    ',',
    '(',
    ')',
    '-',
    '- ',
    '> ',
    '1. ',
    '•',
    '```',
    'https://a.test/x_y',
    'www.b.test',
    `<@${ANA}>`,
    '<@echo>',
    '\u{1f44d}',
    '\u{1f468}\u{200d}\u{1f469}',
    'é',
    '@',
  ]
  const words = (most: number) =>
    Array.from({ length: next(most) }, () => bits[next(bits.length)]).join('')
  return { next, words }
}

it('gives back every word, and the same look, whatever was written', () => {
  const all: Mark[] = ['bold', 'italic', 'strike', 'code']
  const said = (content: readonly Inline[]) =>
    content.map(part => (part.kind === 'text' ? part.text : `<@${part.kind}>`)).join('')
  // Not where an address was found, nor which marks a space has: neither changes what is read.
  const seenLine = (content: readonly Inline[]) =>
    content.flatMap(part =>
      part.kind === 'text'
        ? [...part.text].map(char => (/\s/.test(char) ? char : char + [...part.marks].sort()))
        : [part.kind + [...part.marks].sort()]
    )
  const seen = (blocks: Block[]) =>
    blocks.map(block => {
      if (block.kind === 'line') return ['line', seenLine(block.content)]
      if (block.kind === 'quote') return ['quote', block.lines.map(seenLine)]
      if (block.kind === 'code') return ['code', block.text.replace(/``` $/gm, '```')]
      return [block.kind, 'start' in block && block.start, block.items.map(seenLine)]
    })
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
    expect(seen(parseMessage(writeMessage(blocks))), JSON.stringify(body)).toEqual(seen(blocks))
  }
  function text(words: string, marks: Mark[]): Inline {
    return { kind: 'text', text: words, marks }
  }
})

it('reads the longest message quickly', () => {
  for (const bit of ['*a ', '`a ', '_*~', '\\*', '[', '```\n', 'https://a.test/ ']) {
    const body = bit.repeat(Math.floor(8000 / bit.length))
    const from = performance.now()
    parseMessage(body)
    expect(performance.now() - from, bit).toBeLessThan(200)
  }
})
