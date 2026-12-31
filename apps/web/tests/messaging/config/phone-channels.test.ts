/** The phone's list of channels, as live events, reading, joining and leaving move it: with no request. */
import type { Channel } from '@rocketflare/shared/channels/index'
import { withRead } from '@rocketflare/shared/channels/unread'
import type { Message } from '@rocketflare/shared/messages/index'
import { messagesOf } from '@rocketflare/shared/messages/window'
import { openLists, removedFrom } from '@rocketflare/shared/messaging/live'
import { channelKeys, messageKeys, typingKeys } from '@rocketflare/shared/messaging/query-keys'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FeedWindow, HeldChannel } from '../../../../mobile/src/conversation/feed'
import {
  changeChannel,
  dropConversation,
  dropFromList,
  type HeldList,
} from '../../../../mobile/src/conversations/list'
import { takeEvent } from '../../../../mobile/src/conversations/live'
import { ANN, CHANNEL, channel, idOf, ME, message } from './phone'

const OTHER = idOf(500)
let queries: QueryClient
beforeEach(() => {
  queries = new QueryClient()
  hold(channel({ lastSeq: 5, lastReadSeq: 5 }), channel({ id: OTHER, kind: 'dm' }))
})
afterEach(() => openLists.clear())

const hold = (...items: Channel[]) =>
  queries.setQueryData<HeldList>(channelKeys.list(), { data: { items }, savedAt: null })
const listed = () => queries.getQueryData<HeldList>(channelKeys.list())?.data.items ?? []
const first = () => listed()[0] as Channel
const open = (one: Channel) =>
  queries.setQueryData<HeldChannel>(channelKeys.detail(one.id), { channel: one, savedAt: null })
const opened = (id = CHANNEL) =>
  queries.getQueryData<HeldChannel>(channelKeys.detail(id))?.channel as Channel
const nudge = (entity: string, payload: object = {}) =>
  takeEvent({ type: 'entity.changed', payload: { entity, ...payload } }, queries, ME)
const arrived = (seq: number, part: object = {}) =>
  nudge('messaging:channels', { arrived: { channelId: CHANNEL, seq, authorId: ANN, ...part } })
const showMessages = (...items: Message[]) => {
  openLists.set(CHANNEL, { current: true })
  const rev = Math.max(...items.map(m => m.rev))
  const pages = [{ items, hasOlder: false, hasNewer: false, rev }]
  queries.setQueryData<FeedWindow>(messageKeys.pages(CHANNEL), { pages, pageParams: [{}] })
}
const shown = () =>
  messagesOf(queries.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL))).map(m => m.seq)

describe('the numbers that come with an event', () => {
  it('R1: a message marks its conversation unread wherever it is held, and the others not', () => {
    open(first())
    expect(arrived(6)).toBe(true)
    expect(first()).toMatchObject({ lastSeq: 6, lastReadSeq: 5, unread: true })
    expect(opened()).toMatchObject({ lastSeq: 6, unread: true })
    expect(listed()[1]).toMatchObject({ lastSeq: 0, unread: false })
  })

  it('R1: one’s own message, sent from another device, reads it up to there', () => {
    arrived(6)
    expect(arrived(7, { authorId: ME })).toBe(true)
    expect(first()).toMatchObject({ lastSeq: 7, lastReadSeq: 7, unread: false })
  })

  it('R1: reading on another device moves the mark, forward only', () => {
    arrived(8)
    const read = (seq: number) => nudge('messaging:channels', { read: { channelId: CHANNEL, seq } })
    expect(read(7)).toBe(true)
    expect(first()).toMatchObject({ lastReadSeq: 7, unread: true })
    read(8)
    expect(first().unread).toBe(false)
    read(3)
    expect(first()).toMatchObject({ lastReadSeq: 8, unread: false })
  })

  it('R1: the list is asked for when they are of no use: none came, or it is not held, or is on its way', () => {
    expect(nudge('messaging:channels')).toBe(false)
    expect(arrived(6, { channelId: idOf(9) })).toBe(false)
    let answer = () => {}
    void queries.fetchQuery({
      queryKey: channelKeys.members(CHANNEL),
      queryFn: () => new Promise(done => (answer = () => done(null))),
    })
    expect(arrived(6)).toBe(false)
    expect(first().lastSeq).toBe(5)
    answer()
  })

  it('R1: the conversation with Echo is held open only, and moves there', () => {
    const echo = channel({ id: idOf(77), kind: 'dm', withEcho: true })
    open(echo)
    expect(arrived(1, { channelId: echo.id })).toBe(true)
    expect(opened(echo.id).lastSeq).toBe(1)
    expect(listed()).toHaveLength(2)
  })
})

describe('what this app cannot read in an event', () => {
  const next = message(6)
  it('R6: a message it knows goes in at once; the numbers of one it does not still count', () => {
    showMessages(message(5))
    expect(arrived(6, { message: next })).toBe(true)
    expect(shown()).toEqual([5, 6])
    // The change that follows is one it has.
    expect(nudge(`messaging:changes.${CHANNEL}`, { rev: 6 })).toBe(true)

    for (const strange of [{ ...message(7), body: 7 }, { ...message(7), body: '' }, 'words']) {
      expect(arrived(7, { message: strange })).toBe(true)
      expect(shown()).toEqual([5, 6])
      expect(first().lastSeq).toBe(7)
    }
    // It asks for that one.
    expect(nudge(`messaging:changes.${CHANNEL}`, { rev: 7 })).toBe(false)
    expect(nudge(`messaging:changes.${CHANNEL}`, { rev: 'seven' })).toBe(false)
  })

  it('R6: with no number to go by, what the event is about is asked for', () => {
    expect(arrived(7, { seq: 'seven' })).toBe(false)
    expect(nudge('messaging:threads', { channelId: CHANNEL })).toBe(false)
    expect(nudge('messaging:polls', { id: 1 })).toBe(false)
    expect(takeEvent({ type: 'member.changed' }, queries, ME)).toBe(false)
    // An author of another kind is not this person.
    expect(arrived(8, { authorId: { bot: 1 } })).toBe(true)
    expect(first()).toMatchObject({ lastSeq: 8, unread: true })
  })
})

it('R1: an edit and a reaction go in at once, but not into a message this app read only in part', () => {
  showMessages(message(4), message(5))
  const change = (seq: number, rev: number, change: object) => {
    nudge('messaging:changed', { channelId: CHANNEL, messageId: idOf(seq), rev, change })
    return nudge(`messaging:changes.${CHANNEL}`, { rev })
  }
  const edit = { edit: { body: 'put right', editedAt: new Date(), mentions: [] } }
  const all = [{ emoji: '👍', count: 1, names: ['Me'] }]
  expect(change(5, 6, edit)).toBe(true)
  expect(change(5, 7, { reacted: { by: ME, emoji: '👍', on: true, all } })).toBe(true)
  const now = messagesOf(queries.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL))).at(-1)
  expect(now).toMatchObject({ body: 'put right', reactions: [{ emoji: '👍', mine: true }] })

  showMessages({ ...message(5), raw: { id: idOf(5) } } as Message)
  expect(change(5, 6, edit)).toBe(false)
})

it('R1: a thread read on another device stops saying "New" on its original', () => {
  const thread = {
    replyCount: 2,
    lastSeq: 2,
    lastReplyAt: new Date(),
    repliers: [],
    unread: true,
    lastReadSeq: 0,
  }
  showMessages(message(4), message(5, { thread }))
  const read = (seq: number) =>
    nudge('messaging:threads', { channelId: CHANNEL, rootId: idOf(5), seq })
  const now = () =>
    messagesOf(queries.getQueryData<FeedWindow>(messageKeys.pages(CHANNEL))).at(-1)?.thread
  expect(read(1)).toBe(true)
  expect(now()).toMatchObject({ unread: true, lastReadSeq: 1 })
  read(2)
  expect(now()).toMatchObject({ unread: false, lastReadSeq: 2 })
})

it('who is typing is taken in, and one’s own from another device is not shown', () => {
  const typing = (id: string) =>
    nudge('messaging:typing', { channelId: CHANNEL, rootId: null, person: { id, name: 'A' } })
  expect([typing(ME), typing(ANN), nudge('messaging:typing')]).toEqual([true, true, true])
  expect(queries.getQueryData(typingKeys.in(CHANNEL, null))).toMatchObject([{ id: ANN }])
})

describe('what this phone does itself', () => {
  it('R1: reading here clears the mark in the list and in the open conversation', () => {
    arrived(9)
    open(first())
    expect(changeChannel(queries, CHANNEL, held => withRead(held, 9))).toBe(true)
    expect([first().unread, opened().unread]).toEqual([false, false])
  })

  it('R1: joining and leaving change the open conversation; one that is held nowhere is asked for', () => {
    const reading = channel({ id: idOf(8), isMember: false })
    open(reading)
    // In no list until it is asked for again, so it does not count as taken.
    expect(changeChannel(queries, reading.id, held => ({ ...held, isMember: true }))).toBe(false)
    expect(opened(reading.id).isMember).toBe(true)
    changeChannel(queries, CHANNEL, held => ({ ...held, isMember: false, unread: false }))
    arrived(6)
    // Nothing is unread to somebody who has left.
    expect(first()).toMatchObject({ isMember: false, lastSeq: 6, unread: false })
    expect(changeChannel(queries, idOf(9), held => held)).toBe(false)
  })

  it('R1: being taken out of a conversation drops all that is held of it, and of no other', () => {
    open(first())
    showMessages(message(5))
    const event = (payload: object) => ({
      type: 'entity.changed',
      payload: { entity: 'messaging:channels', ...payload },
    })
    expect(removedFrom(event({}))).toBeNull()
    expect(removedFrom(event({ removed: { channelId: 'nonsense' } }))).toBeNull()
    const id = removedFrom(event({ removed: { channelId: CHANNEL } }))
    expect(id).toBe(CHANNEL)
    dropConversation(queries, CHANNEL)
    expect(queries.getQueryData(messageKeys.pages(CHANNEL))).toBeUndefined()
    expect(opened()).toBeNull()
    expect(listed().map(c => c.id)).toEqual([OTHER])
  })

  it('R1: a conversation that is not there for them leaves the list at once', () => {
    dropFromList(queries, CHANNEL)
    expect(listed().map(c => c.id)).toEqual([OTHER])
    dropFromList(new QueryClient(), CHANNEL)
  })
})
