import { describe, expect, it } from 'vitest'
import { FRESH, type LockEvent, type LockState, nextLock } from '../../src/native/lock/lock-state'

const graceMs = 60_000
const away = (now: number): LockEvent => ({ type: 'away', now })
const back = (now: number): LockEvent => ({ type: 'back', now, graceMs })
const passed = (now: number): LockEvent => ({ type: 'passed', now })
const run = (from: LockState, ...events: LockEvent[]) => events.reduce(nextLock, from)
const OPEN = run(FRESH, passed(0))

describe('the lock', () => {
  it('asks at every start, and opens on a pass', () => {
    expect(FRESH).toMatchObject({ locked: true, covered: true })
    expect(OPEN).toMatchObject({ locked: false, covered: false })
  })

  it('covers at once when the app leaves, and asks only after the time allowed', () => {
    expect(run(OPEN, away(0))).toMatchObject({ locked: false, covered: true })
    expect(run(OPEN, away(0), back(graceMs - 1))).toMatchObject({ locked: false, covered: false })
    expect(run(OPEN, away(0), back(graceMs))).toMatchObject({ locked: true, covered: true })
  })

  it('counts from when the app left, not from the last of several signs of it', () => {
    expect(run(OPEN, away(0), away(graceMs - 1), back(graceMs)).locked).toBe(true)
  })

  it('a clock set back while away locks', () => {
    expect(run(OPEN, away(5000), back(4000)).locked).toBe(true)
  })

  it('leaving and coming back quickly does not open a locked app', () => {
    expect(run(FRESH, away(0), back(1))).toMatchObject({ locked: true, covered: true })
  })

  it('a pass on the phone’s own PIN screen counts, however long it took and whichever comes first', () => {
    const late = 5 * graceMs
    expect(run(OPEN, away(0), back(late), passed(late)).locked).toBe(false)
    expect(run(FRESH, away(0), passed(late))).toMatchObject({ locked: false, covered: true })
    expect(run(FRESH, away(0), passed(late), back(late + 1))).toMatchObject({
      locked: false,
      covered: false,
    })
  })
})
