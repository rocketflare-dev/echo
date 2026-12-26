/** The phone app's message box: what it leaves on the phone, looks for and says, and how a message is cut to be drawn. */
import { labelOf as nameOf } from '@rocketflare/shared/messages/format'
import { describe, expect, it } from 'vitest'
import {
  draftToKeep,
  EMPTY_DRAFT,
  emojiIn,
  isClosed,
  keptDraft,
  labelOf,
} from '../../../../mobile/src/conversation/box'
import { savedSchema } from '../../../../mobile/src/conversation/outbox'
import { pieceSays, piecesOf } from '../../../../mobile/src/conversation/pieces'
import { readChannelOf, readMessage } from '../../../../mobile/src/server/read'
import { ANN, channel, idOf, message } from './phone'

describe('a draft', () => {
  const mentions = [{ id: ANN, name: 'Ann Lee' }]

  it('R1: is kept with its formatting, its mentions and what it is about', () => {
    const about = { id: idOf(1), rootId: null, seq: 1, author: 'Ann', text: 'Hi', deleted: false }
    const draft = { body: `*Hi* <@${ANN}>`, mentions, about }
    expect(keptDraft(draftToKeep(draft))).toEqual(draft)
    expect(draftToKeep({ ...EMPTY_DRAFT, about })).toBe('')
  })

  it('R1: kept by the app before this one, it opens with its mentions', () => {
    const older = { text: 'Hi @Ann Lee ', mentions: [{ start: 3, end: 11, target: ANN }] }
    expect(keptDraft(JSON.stringify(older))).toEqual({ body: `Hi <@${ANN}> `, mentions })
  })

  it('is nothing when it cannot be read', () => {
    expect(keptDraft('not a draft')).toEqual(EMPTY_DRAFT)
    expect(keptDraft('{"body":1}')).toEqual(EMPTY_DRAFT)
  })
})

it('R1: an emoji is looked for by a name, never in a time or a smiley', () => {
  const at = (q: string) => ({ indicator: ':', q })
  expect(['ta', 'tada:', '+1'].map(q => emojiIn(at(q)))).toEqual(['ta', 'tada', '+1'])
  for (const q of ['', 't', '30', ')', 'and then']) expect(emojiIn(at(q)), q).toBeNull()
  expect(emojiIn({ indicator: '@', q: 'tada' })).toBeNull()
  expect([isClosed(at('tada:')), isClosed(at('tada')), isClosed(null)]).toEqual([
    true,
    false,
    false,
  ])
})

describe('drawing a message', () => {
  const says = (body: string, plain?: boolean) =>
    piecesOf(body, plain).map(piece => [
      piece.kind,
      pieceSays(piece, nameOf([{ id: ANN, name: 'Ann Lee' }])),
    ])

  it('R1: lines beside each other are one text, and lists, quotes and code stand apart', () => {
    expect(
      says(`Hi *you*\n\n<@${ANN}>\n\n- a\n- _b_\n\n> said\n\`\`\`\nx <@${ANN}>\n\`\`\`\nbye`)
    ).toEqual([
      ['words', 'Hi you\n\n@Ann Lee'],
      ['bullets', 'a\nb'],
      ['quote', 'said'],
      ['code', 'x @Ann Lee'],
      ['words', 'bye'],
    ])
  })

  it('R1: Echo’s answers keep their marks, and still have their mentions', () => {
    expect(says(`- *a* <@${ANN}>`, true)).toEqual([['words', '- *a* @Ann Lee']])
  })
})

describe('what the empty box says', () => {
  it('has a # for a public channel only', () => {
    expect(labelOf(channel(), null)).toBe('Message #general')
    expect(labelOf(channel({ kind: 'private' }), null)).toBe('Message general')
    expect(labelOf(channel({ kind: 'private' }), 'root')).toBe('Reply in thread')
  })
})

describe('from a server that is newer in some other part', () => {
  const about = { id: idOf(1), rootId: null, seq: 1, author: 'Ann', text: 'Hi', deleted: false }

  it('R2, R4: a message keeps Echo’s place among the faces, and what it asks about', () => {
    const thread = { replyCount: 1, lastSeq: 1, lastReplyAt: new Date(), repliers: [], echoAt: 0 }
    const raw = { ...message(2), about, thread: { ...thread, unread: false }, reactions: 'new' }
    const got = readMessage(JSON.parse(JSON.stringify(raw)))
    expect(got).toMatchObject({ about, thread: { echoAt: 0 } })
    expect(readMessage({ ...raw, about: { id: 1 } })?.about).toBeUndefined()
  })

  it('R3, R5: a channel keeps its picture, and says that owners read it', () => {
    const raw = { ...channel({ pictureUrl: '/p.png', ownersRead: true }), notify: 'new' }
    expect(readChannelOf(raw)).toMatchObject({ pictureUrl: '/p.png', ownersRead: true })
  })

  it('R4: a question that was not sent still knows what it is about', () => {
    const one = { clientId: idOf(3), channelId: idOf(4), rootId: idOf(1), body: 'x', mentions: [] }
    const [kept] = savedSchema.parse([{ ...one, about, createdAt: new Date() }])
    expect(kept).toMatchObject({ about, failed: true })
  })
})
