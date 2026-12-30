/** What an app sends as a card, and the same words as a message's body. */
import { appNameSchema, postSchema } from '@rocketflare/shared/apps/index'
import { newCardSchema } from '@rocketflare/shared/cards/index'
import { cardBody, plainWords, withoutTokens } from '@rocketflare/shared/cards/text'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { type Block, parseMessage } from '@rocketflare/shared/messages/format'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { describe, expect, it } from 'vitest'

const looks = (blocks: Block[]): unknown[] =>
  blocks.flatMap((block): unknown[] =>
    block.kind === 'line'
      ? block.content.map(part =>
          part.kind === 'text' ? [part.text, part.marks, part.href] : part
        )
      : [block.kind]
  )

describe('a card as text', () => {
  it.each([
    '*bold* _it_ ~no~ `code`',
    '- a list',
    '> a quote',
    '1. first',
    'a \\* b',
    '[x](y) snake_case',
  ])('shows %s as it was written', words => {
    expect(looks(parseMessage(plainWords(words)))).toEqual([[words, [], undefined]])
  })

  it.each([
    '<@channel> <@echo> <@01a1a041-4d7b-4343-8e09-f95f03ed393d>',
    '<<@channel>>',
    '<<<@channel>@channel>>',
    '<<@a>@channel>',
    '<@<@channel>>',
    '<@a<@channel>b>',
  ])('mentions nobody by writing %s', token => {
    const isWords = (text: string) => splitMentions(text).every(part => part.kind === 'text')
    expect(isWords(withoutTokens(token))).toBe(true)
    expect(isWords(plainWords(token))).toBe(true)
    // A field's name and value are written apart, and as links.
    const url = 'https://a.example'
    const card = { title: token, url, fields: [{ name: token, value: token, url }], actions: [] }
    expect(isWords(cardBody(card))).toBe(true)
  })

  it('shows any words as they were typed, or without their signs, and never formatted', () => {
    const awkward = [
      '[:~.@/https://a.example~•-[](https://a.example)',
      'one\r- two',
      'https://a.example/\\_x',
      '[a](https://a.example) *b*',
    ]
    const pieces = [
      '*',
      '_',
      '~',
      '`',
      '\\',
      '[',
      ']',
      '(',
      ')',
      ' ',
      'a',
      '- ',
      '> ',
      '1. ',
      '•',
      'https://a.example',
    ]
    // The same pieces every run.
    let seed = 7
    const next = (max: number) => {
      seed = (seed * 48271) % 2147483647
      return seed % max
    }
    for (let i = 0; i < 3000; i++)
      awkward.push(Array.from({ length: 1 + next(9) }, () => pieces[next(pieces.length)]).join(''))
    let kept = 0
    for (const words of awkward) {
      const seen = looks(parseMessage(plainWords(words)))
      const text = seen.map(part => {
        expect(Array.isArray(part) && (part[1] as unknown[]).length === 0, words).toBe(true)
        return (part as string[])[0]
      })
      if (text.join('') === words.replace(/[\r\n]/g, '')) kept++
    }
    expect(kept / awkward.length).toBeGreaterThan(0.99)
  })

  it('never shows one address as a link to another', () => {
    const fields = [{ name: 'Site', value: 'https://bank.example', url: 'https://evil.example/x' }]
    expect(cardBody({ fields, actions: [] })).toBe(
      'Site: https://bank.example https://evil.example/x'
    )
  })

  it('takes no time over many signs', () => {
    const started = performance.now()
    withoutTokens('<'.repeat(200_000))
    expect(performance.now() - started).toBeLessThan(500)
  })

  it('holds every part, and its links lead where the card’s do', () => {
    const card = newCardSchema.parse({
      title: 'Checkout [error] rate',
      url: 'https://houston.example/monitors/1?a=(b)',
      status: { label: 'Firing', tone: 'bad' },
      text: 'Above *5%*',
      fields: [{ name: 'Value', value: '8.2%' }],
      actions: [{ label: 'Open', url: 'https://houston.example/explorer' }],
    })
    const blocks = parseMessage(cardBody({ ...card, above: 'Look' }))
    const links = blocks.flatMap(block =>
      block.kind === 'line'
        ? block.content.flatMap(part =>
            part.kind === 'text' && part.href ? [[part.text, part.href]] : []
          )
        : []
    )
    expect(links).toEqual([
      ['Checkout [error] rate', 'https://houston.example/monitors/1?a=%28b%29'],
      ['Open', 'https://houston.example/explorer'],
    ])
    expect(blocks).toHaveLength(5)
  })

  it('is never longer than a message', () => {
    const url = `https://a.example/${'x'.repeat(900)}`
    const card = newCardSchema.parse({
      text: 'y'.repeat(3000),
      fields: Array.from({ length: 10 }, () => ({ name: 'n', value: 'v'.repeat(500), url })),
    })
    expect(cardBody(card).length).toBeLessThanOrEqual(MESSAGE_BODY_MAX)
  })
})

describe('what an app may send', () => {
  it('drops what this server does not know, and takes an unknown tone as neutral', () => {
    const { card } = postSchema.parse({
      card: { title: 'A', status: { label: 'B', tone: 'purple' }, form: { a: 1 } },
    })
    expect(card).toEqual({
      title: 'A',
      status: { label: 'B', tone: 'neutral' },
      fields: [],
      actions: [],
    })
  })

  it.each(['http://a.example', 'javascript:alert(1)', 'https://me:pw@a.example'])(
    'refuses %s',
    url => {
      expect(newCardSchema.safeParse({ title: 'A', url }).success).toBe(false)
    }
  )

  it('keeps an icon it knows, on the card and a field, and drops one it does not', () => {
    const read = (icon: string) =>
      newCardSchema.parse({ icon, title: 'A', fields: [{ name: 'B', value: 'C', icon }] })
    expect(read('merge')).toMatchObject({ icon: 'merge', fields: [{ icon: 'merge' }] })
    expect(read('sparkles').icon).toBeUndefined()
    expect(read('sparkles').fields[0]?.icon).toBeUndefined()
  })

  it('refuses nothing at all, and Echo’s own name', () => {
    expect(postSchema.safeParse({}).success).toBe(false)
    expect(postSchema.safeParse({ card: {} }).success).toBe(false)
    expect(appNameSchema.safeParse(' ECHO ').success).toBe(false)
    expect(appNameSchema.safeParse('Houston').success).toBe(true)
  })
})
