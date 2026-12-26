/** The phone app's list of messages: its lines, where it opens, and when it follows what arrives. */
import { describe, expect, it } from 'vitest'
import {
  isReplaced,
  linkStep,
  openedTo,
  runningOut,
  staysAtBottom,
} from '../../../../mobile/src/conversation/place'
import {
  firstUnread,
  landingRow,
  newestShown,
  type Row,
  rowsOf,
} from '../../../../mobile/src/conversation/rows'
import { idOf, ME, message } from './phone'

const run = (from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => message(from + i))
const lines = (rows: Row[]) =>
  rows.map(row =>
    row.kind === 'message' ? `${row.grouped ? '+' : ''}${row.message.seq}` : row.kind
  )
const mine = { author: { id: ME, name: 'Me', avatarUrl: null } }

describe('its lines', () => {
  it('names each day, and one person’s messages within five minutes once', () => {
    const later = message(4, { createdAt: new Date(2027, 0, 5, 9, 4) })
    const rows = rowsOf([message(1), message(2), message(3, mine), later, message(9)])
    expect(lines(rows)).toEqual(['day', '1', '+2', '3', 'day', '4', 'day', '9'])
  })

  it('gives everybody who left a name of their own', () => {
    expect(lines(rowsOf([message(1, { author: null }), message(2, { author: null })]))).toEqual([
      'day',
      '1',
      '2',
    ])
  })
})

describe('where it opens', () => {
  it('R1: at the first message somebody else wrote since, under a “New” line', () => {
    const messages = [message(1), message(2, mine), message(3), message(4)]
    const rows = rowsOf(messages, firstUnread(messages, 1, ME))
    expect(lines(rows)).toEqual(['day', '1', '2', 'new', '3', '+4'])
    expect(rows[landingRow(rows, undefined)]?.kind).toBe('new')
  })

  it('R1: at a linked message, before the unread ones', () => {
    const messages = run(1, 9)
    const rows = rowsOf(messages, firstUnread(messages, 6, ME))
    expect(rows[landingRow(rows, 3)]).toMatchObject({ kind: 'message', message: { seq: 3 } })
  })

  it('R1: at the newest message when all is read, or the linked one is not there', () => {
    const rows = rowsOf(run(1, 9), firstUnread(run(1, 9), null, ME))
    expect(landingRow(rows, undefined)).toBe(-1)
    expect(landingRow(rows, 40)).toBe(-1)
  })
})

describe('while it is read', () => {
  const at = (y: number, content = 2000) => ({ y, viewport: 500, content })

  it('R1: follows new messages at the bottom, until the reader moves up', () => {
    expect(staysAtBottom(true, at(1500), at(1500, 2080))).toBe(true)
    expect(staysAtBottom(true, at(1500), at(1200))).toBe(false)
    expect(staysAtBottom(false, at(1200), at(1200, 2080))).toBe(false)
    expect(staysAtBottom(false, at(1200), at(1490))).toBe(true)
  })

  it('asks for the page before or after while there is still something to read', () => {
    expect(runningOut(at(600, 9000))).toEqual({ older: true, newer: false })
    expect(runningOut(at(4000, 9000))).toEqual({ older: false, newer: false })
    expect(runningOut(at(8000, 9000))).toEqual({ older: false, newer: true })
  })

  it('opens anew only for another part of the conversation', () => {
    const held = rowsOf(run(100, 150))
    expect(isReplaced(held, rowsOf(run(50, 150)))).toBe(false)
    expect(isReplaced(held, rowsOf(run(150, 200)))).toBe(false)
    expect(isReplaced(held, rowsOf(run(1, 50)))).toBe(true)
    expect(isReplaced([], held)).toBe(false)
  })

  it('R1: a linked message is loaded once, and gone to when it is there', () => {
    expect(linkStep(undefined, false, false)).toBe('none')
    expect(linkStep(70, true, false)).toBe('go')
    expect(linkStep(70, false, false)).toBe('load')
    expect(linkStep(70, false, true)).toBe('wait')
    // The page it came with shares messages with the last, so the list did not open anew.
    expect(isReplaced(rowsOf(run(1, 53)), rowsOf(run(45, 82)))).toBe(false)
    expect(linkStep(70, true, true)).toBe('go')
  })

  it('R2: has shown a message once any of it is on screen, and a day line is none', () => {
    const rows = rowsOf(run(1, 4), idOf(3))
    expect(newestShown(rows.slice(0, 3))).toBe(2)
    expect(newestShown(rows.slice(0, 1))).toBe(0)
  })

  it('R2: opening reads a long backlog, but a saved copy only as far as it goes', () => {
    expect(openedTo(320, false, 176)).toBe(320)
    expect(openedTo(320, true, 176)).toBe(176)
  })
})
