/** Web addresses in a message: which text becomes a link, and what never does. */
import { describe, expect, it } from 'vitest'
import { splitLinks } from '@/messaging/ui/messages/links'

const hrefs = (text: string) => splitLinks(text).flatMap(part => part.href ?? [])

describe('web addresses in a message', () => {
  it.each([
    ['See https://a.test/x?y=1#z for more', ['https://a.test/x?y=1#z']],
    ['(at https://a.test/x).', ['https://a.test/x']],
    ['https://a.test/Echo_(app), then', ['https://a.test/Echo_(app)']],
    ['www.a.test and http://b.test!', ['https://www.a.test', 'http://b.test']],
    ['https://a.test\nhttps://b.test', ['https://a.test', 'https://b.test']],
  ])('%s', (text, expected) => {
    expect(hrefs(text)).toEqual(expected)
    expect(
      splitLinks(text)
        .map(part => part.text)
        .join('')
    ).toBe(text)
  })

  it.each([
    'javascript:alert(1)',
    'data:text/html,hi',
    'https://',
    'www.',
    'www.nothing',
    'sam@www.a.test',
    'plain text',
  ])('%s is not a link', text => {
    expect(splitLinks(text)).toEqual([{ text }])
  })
})
