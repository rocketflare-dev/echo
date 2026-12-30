/** An app's messages and cards on the phone: what it reads, and what it offers for them. */
import type { MessageCard } from '@rocketflare/shared/cards/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { describe, expect, it } from 'vitest'
import { linksOf, shortFirst } from '../../../../mobile/src/apps/links'
import { authorToBlock } from '../../../../mobile/src/blocking/blocked'
import { rowsOf } from '../../../../mobile/src/conversation/rows'
import { whoSees } from '../../../../mobile/src/reports/words'
import { isPartly, isUnknown, readMessage } from '../../../../mobile/src/server/read'
import { ANN, idOf, ME, message } from './phone'

const app = { app: { id: idOf(70) }, author: { id: idOf(70), name: 'GitHub', avatarUrl: null } }
const card: MessageCard = {
  source: { name: 'acme/shop', url: 'https://example.com/shop' },
  title: 'Fix the till',
  url: 'https://example.com/1',
  status: { label: 'Merged', tone: 'done' },
  fields: [
    { name: 'Branch', value: 'till', url: 'https://example.com/till' },
    { name: 'Author', value: 'ann' },
  ],
  actions: [
    { label: 'View', url: 'https://example.com/1' },
    { label: 'Bad', url: 'javascript:alert(1)' },
  ],
}
const wire = (one: object) => JSON.parse(JSON.stringify(one))
const read = (part: object) => readMessage({ ...wire(message(1, app)), ...part }) as Message

describe('an app’s message on the phone', () => {
  it('is read with its card, also where something else of it is newer than the phone', () => {
    const newer = { reactions: 'none' }
    for (const part of [{}, newer])
      expect(read({ card, ...part })).toMatchObject({ app: app.app, card, author: app.author })
    expect(read({ via: 'Claude', ...newer }).via).toBe('Claude')
  })

  it('shows the words where the card cannot be read, and says nothing is missing', () => {
    const one = read({ card: { title: 7 } })
    expect([one.card, one.body, isPartly(one), isUnknown(one)]).toEqual([
      undefined,
      'message 1',
      false,
      false,
    ])
    const tone = read({ card: { ...card, icon: 'hologram', status: { label: 'Odd', tone: 'x' } } })
    expect(tone.card).toMatchObject({ status: { label: 'Odd', tone: 'neutral' } })
    expect(tone.card?.icon).toBeUndefined()
  })

  it('cannot be blocked, and nobody is told of a report', () => {
    expect(authorToBlock(message(1, app), ME)).toBeNull()
    expect(authorToBlock(message(1), ME)?.id).toBe(ANN)
    expect(whoSees(message(1, app))).not.toContain('not told')
  })

  it('what a person posted through another app starts a run of its own', () => {
    const rows = rowsOf([message(1), message(2, { via: 'Claude' }), message(3, { via: 'Claude' })])
    expect(rows.flatMap(row => (row.kind === 'message' ? [row.grouped] : []))).toEqual([
      false,
      false,
      true,
    ])
  })

  it('offers a screen reader each other place a card leads, once, and only https', () => {
    expect(linksOf(card)).toEqual([
      { label: 'Open acme/shop', url: 'https://example.com/shop' },
      { label: 'Open Branch: till', url: 'https://example.com/till' },
    ])
  })

  it('puts short fields on one line, before the long ones', () => {
    const fields = ['main', 'a commit with a long first line', 'ann'].map(value => ({
      name: 'x',
      value,
    }))
    expect(shortFirst(fields).map(one => one.value)).toEqual([
      'main',
      'ann',
      'a commit with a long first line',
    ])
  })
})
