/** The phone app's reactions: a tap, the server's answer and a live change, in any order. */
import type { Message } from '@rocketflare/shared/messages/index'
import { COMMON_EMOJI, QUICK_EMOJI } from '@rocketflare/shared/reactions/common'
import { emojiSchema, type Reaction } from '@rocketflare/shared/reactions/index'
import { reactedBy } from '@rocketflare/shared/reactions/show'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { isOneEmoji } from '../../../../mobile/src/conversation/one-emoji'
import {
  createReactor,
  reactionsShown,
  type Want,
} from '../../../../mobile/src/conversation/reactor'
import { CHANNEL, idOf, message } from './phone'

const YES = '\u{1f44d}'
const PARTY = '\u{1f389}'
const at = { id: idOf(1), channelId: CHANNEL }
const reaction = (part: Partial<Reaction> = {}): Reaction => ({
  emoji: YES,
  count: 1,
  mine: false,
  names: ['Ann'],
  ...part,
})
const mineToo = reaction({ count: 2, mine: true, names: ['Ann', 'Me'] })

/** What the phone holds, and requests answered by hand. */
let held: Message
let asked: { want: Want; answer(message: Message): void; fail(error: Error): void }[]
let refused: Mock<(error: unknown, missed?: Want) => void>
let reactor: ReturnType<typeof createReactor>
beforeEach(() => {
  held = message(1, { reactions: [reaction()] })
  asked = []
  refused = vi.fn()
  reactor = createReactor({
    put: (_, want) =>
      new Promise((answer, fail) => {
        asked.push({ want, answer, fail })
      }),
    isMine: (_, emoji) => held.reactions.some(r => r.emoji === emoji && r.mine),
    saved: async next => hold(next.rev, next.reactions),
    refused: (_, error, missed) => refused(error, missed),
  })
})
/** From an answer or a live change: the newest is kept. */
function hold(rev: number, reactions: Reaction[]) {
  if (rev >= held.rev) held = message(1, { rev, reactions })
}
const shown = () => reactionsShown(held.reactions, reactor.wants(at.id), 'Me')
const settle = () => new Promise(resolve => setTimeout(resolve, 0))
const answer = async (i: number, rev: number, reactions: Reaction[]) => {
  asked[i]?.answer(message(1, { rev, reactions }))
  await settle()
}

describe('a tap on a reaction', () => {
  it('R3: it shows at once, and the answer changes nothing that is seen', async () => {
    reactor.toggle(at, YES)
    expect(shown()).toEqual([mineToo])
    await answer(0, 2, [mineToo])
    expect([shown(), reactor.wants(at.id)]).toEqual([[mineToo], []])
  })

  it('R3: the live change before the answer does not count it twice', async () => {
    reactor.toggle(at, YES)
    hold(2, [mineToo])
    expect(shown()).toEqual([mineToo])
    await answer(0, 2, [mineToo])
    expect(shown()).toEqual([mineToo])
  })

  it('R3: somebody else’s live change is kept, before the answer and after it', async () => {
    reactor.toggle(at, YES)
    hold(2, [reaction({ count: 2, names: ['Ann', 'Ben'] })])
    expect(shown()[0]).toMatchObject({ count: 3, mine: true })
    await answer(0, 3, [reaction({ count: 3, mine: true, names: ['Ann', 'Ben', 'Me'] })])
    hold(4, [reaction({ count: 2, mine: true, names: ['Ben', 'Me'] })])
    expect(shown()[0]).toMatchObject({ count: 2, mine: true })
  })

  it('R3: an answer older than what is held does not bring the old one back', async () => {
    reactor.toggle(at, YES)
    hold(5, [mineToo, reaction({ emoji: PARTY })])
    await answer(0, 2, [mineToo])
    expect(shown().map(r => r.emoji)).toEqual([YES, PARTY])
  })

  it('R3: refused, it is put back and said', async () => {
    reactor.toggle(at, YES)
    asked[0]?.fail(new Error('no'))
    await settle()
    expect(shown()).toEqual([reaction()])
    expect(refused).toHaveBeenCalledWith(expect.any(Error), { emoji: YES, on: true })
  })

  it('R3: a double tap ends as it began, with one request at a time', async () => {
    reactor.toggle(at, YES)
    reactor.toggle(at, YES)
    expect([shown(), asked.length]).toEqual([[reaction()], 1])
    await answer(0, 2, [mineToo])
    // The first is done by now; what is seen is still what they last meant.
    expect([shown(), asked[1]?.want]).toEqual([[reaction()], { emoji: YES, on: false }])
    await answer(1, 3, [reaction()])
    expect([shown(), asked.length]).toEqual([[reaction()], 2])
  })

  it('R3: three taps ask once more only if the last differs from what was asked', async () => {
    for (let i = 0; i < 3; i++) reactor.toggle(at, YES)
    await answer(0, 2, [mineToo])
    expect([shown(), asked.length]).toEqual([[mineToo], 1])
  })

  it('R3: refused after they changed their mind, nothing is said', async () => {
    reactor.toggle(at, YES)
    reactor.toggle(at, YES)
    asked[0]?.fail(new Error('no'))
    await settle()
    expect([shown(), refused.mock.calls[0]?.[1]]).toEqual([[reaction()], undefined])
  })

  it('R3: two emoji go side by side, and one refused leaves the other', async () => {
    reactor.toggle(at, YES)
    reactor.add(at, PARTY)
    expect(shown().map(r => [r.emoji, r.mine])).toEqual([
      [YES, true],
      [PARTY, true],
    ])
    asked[1]?.fail(new Error('no'))
    await settle()
    expect(shown()).toEqual([mineToo])
  })

  it('R3: adding one that is already theirs from the full set leaves it on', () => {
    hold(2, [mineToo])
    reactor.add(at, YES)
    expect([shown(), asked.length]).toEqual([[mineToo], 0])
  })
})

describe('emoji without the engine’s help', () => {
  const FAMILY = '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'
  const ENGLAND = '\u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}'

  it('R3: every emoji offered, and the usual shapes typed, are one emoji to the phone and the server', () => {
    const offered = [...COMMON_EMOJI.map(([emoji]) => emoji), ...QUICK_EMOJI]
    const typed = [FAMILY, ENGLAND, '\u{1f1ec}\u{1f1e7}', '\u{1f44d}\u{1f3fd}', '1\ufe0f\u20e3']
    for (const emoji of [...offered, ...typed])
      expect([emoji, isOneEmoji(emoji), emojiSchema.safeParse(emoji).success]).toEqual([
        emoji,
        true,
        true,
      ])
  })

  it('R3: the phone never offers to send what the server would refuse', () => {
    const parts = [
      YES,
      PARTY,
      FAMILY,
      ENGLAND,
      '\u{1f1ec}',
      '\u{1f3fd}',
      '\u200d',
      '\ufe0f',
      '1',
      'a',
      ' ',
    ]
    const tried = ['', ...parts, ...parts.flatMap(a => parts.map(b => a + b)), YES.repeat(30)]
    const wrong = tried.filter(text => isOneEmoji(text) && !emojiSchema.safeParse(text).success)
    expect(wrong).toEqual([])
  })

  it('R3: who reacted reads as the engine’s own list would', () => {
    const list = new Intl.ListFormat('en')
    const names = ['Ann', 'Ben', 'Cat']
    for (let n = 1; n <= 3; n++)
      expect(reactedBy({ count: n, names: names.slice(0, n) })).toBe(list.format(names.slice(0, n)))
    expect(reactedBy({ count: 4, names })).toBe(list.format([...names, '1 other']))
    expect(reactedBy({ count: 9, names: ['Ann'] })).toBe('Ann and 8 others')
  })
})
