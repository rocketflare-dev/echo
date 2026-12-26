/** The Markdown a model slips into, as the marks a message has. */
import { parseMessage } from '@rocketflare/shared/messages/format'
import { describe, expect, it } from 'vitest'
import { toMarks } from '@/messaging/server/echo/marks'

describe('Echo’s answers in the marks of a message', () => {
  it.each([
    ['**Friday** at nine', '*Friday* at nine'],
    ['## What was decided', '*What was decided*'],
    ['# **Plan** #', '*Plan*'],
    ['* one\n* two\n+ three', '- one\n- two\n- three'],
    ['__really__ and ~~gone~~', '_really_ and ~gone~'],
    ['see [the notes](https://example.com/a_b)', 'see the notes (https://example.com/a_b)'],
    ['```ts\nconst a = 1\n```', '```\nconst a = 1\n```'],
  ])('%j', (markdown, marks) => expect(toMarks(markdown)).toBe(marks))

  it.each([
    'Nothing to change.',
    '*bold* and _italic_, ~gone~ and `code`',
    '- one\n- two\n1. first\n> said',
    '2 * 3 ** 4 and snake__case__name',
    '`**kept**` and\n```\n# kept **too**\n* so\n```',
    '#general is a channel',
  ])('leaves %j', text => expect(toMarks(text)).toBe(text))

  it('reads as formatting', () => {
    expect(parseMessage(toMarks('**Done**\n* one\n* two')).map(block => block.kind)).toEqual([
      'line',
      'bullets',
    ])
  })
})
