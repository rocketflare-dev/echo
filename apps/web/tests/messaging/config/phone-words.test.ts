/** What the phone says aloud, and where "New" begins in a thread one has started. */
import { expect, it } from 'vitest'
import { firstUnread } from '../../../../mobile/src/conversation/rows'
import { aloud } from '../../../../mobile/src/conversation/spoken'
import { ANN, idOf, ME, message } from './phone'

it.each([
  ['**Friday** at `10:00`, ~~not~~ _now_', 'Friday at 10:00, not now'],
  ['# Plan\n> *quoted*', 'Plan\nquoted'],
  ['```ts\nconst a = 1\n```', 'const a = 1'],
  // Not marks: they are what was written.
  ['2*3*4 and snake_case_name, a ** b, 5 * 6 * 7', '2*3*4 and snake_case_name, a ** b, 5 * 6 * 7'],
  ['#general is a channel', '#general is a channel'],
  ['https://a.test/x_y_z', 'https://a.test/x_y_z'],
])('says %j without its marks', (text, said) => {
  expect(aloud(text)).toBe(said)
})

it('Echo’s first answer to one’s own question is not "New"; what follows, and other threads, are', () => {
  const root = message(1, { author: { id: ME, name: 'Me', avatarUrl: null } })
  const answer = message(1, {
    id: idOf(10),
    author: null,
    echo: { state: 'answered', sources: [] },
  })
  const more = message(2, { id: idOf(11) })
  expect(firstUnread([answer], 0, ME, root)).toBeUndefined()
  expect(firstUnread([answer, more], 0, ME, root)).toBe(more.id)
  expect(firstUnread([answer], 0, ANN, root)).toBe(answer.id)
  expect(firstUnread([answer], 0, ME)).toBe(answer.id)
  expect(firstUnread([more], 0, ME, root)).toBe(more.id)
})
