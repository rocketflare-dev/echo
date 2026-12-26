/** What the phone app marks as read, and when. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createReadMarker, type Reader } from '../../../../mobile/src/conversation/read-marker'

let told: number[]
let done: number[]
let inFront: boolean
let answers: () => Promise<unknown>
beforeEach(() => {
  vi.useFakeTimers()
  told = []
  done = []
  inFront = true
  answers = async () => null
})
afterEach(() => vi.useRealTimers())

const open = (reader: Partial<Reader> = {}) =>
  createReadMarker({
    reader: { isMember: true, lastReadSeq: 5, unreadMentions: 0, ...reader },
    inFront: () => inFront,
    tell: seq => {
      told.push(seq)
      return answers()
    },
    done: seq => done.push(seq),
  })
const settle = () => vi.advanceTimersByTimeAsync(300)

it('R2: says once how far a run of messages was read, and the list hears it', async () => {
  const marker = open()
  for (const seq of [6, 7, 9, 8]) marker.mark(seq)
  await settle()
  expect([told, done]).toEqual([[9], [9]])
  marker.mark(9)
  await settle()
  expect(told).toEqual([9])
})

it('R2: marks nothing while nobody can see it, and not for someone who has not joined', async () => {
  const marker = open()
  inFront = false
  marker.mark(8)
  await settle()
  open({ isMember: false }).mark(8)
  await settle()
  expect(told).toEqual([])
  inFront = true
  marker.mark(8)
  await settle()
  expect(told).toEqual([8])
})

it('R2: says again what the server did not hear', async () => {
  const marker = open()
  answers = async () => {
    throw new Error('offline')
  }
  marker.mark(8)
  await settle()
  expect(done).toEqual([])
  answers = async () => null
  marker.mark(8)
  await settle()
  expect([told, done]).toEqual([[8, 8], [8]])
})

it('R2: reads a mention in a message that was read before', async () => {
  const mentioned = open({ unreadMentions: 1 })
  mentioned.mark(5)
  await settle()
  expect(told).toEqual([5])

  const edited = open()
  edited.update({ isMember: true, lastReadSeq: 5, unreadMentions: 1 })
  await settle()
  expect(told).toEqual([5, 5])
})

it('R2: what was seen just before leaving still counts', async () => {
  const marker = open()
  marker.mark(8)
  marker.close()
  await settle()
  expect(told).toEqual([8])
})
