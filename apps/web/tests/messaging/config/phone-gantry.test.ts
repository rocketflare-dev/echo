/** Gantry on the phone: what it reads, when it asks, and what it offers, in the words it shares with the web. */
import type { GantryThing } from '@rocketflare/shared/gantry/index'
import { thingLoader } from '@rocketflare/shared/gantry/load'
import { answersOf, type GantryButton, inOwnWords, offerOf } from '@rocketflare/shared/gantry/offer'
import { saidOf } from '@rocketflare/shared/gantry/said'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createOnScreen } from '../../../../mobile/src/conversation/on-screen'
import {
  gantryDoneReader,
  gantryLinksReader,
  gantryStatusReader,
} from '../../../../mobile/src/server/read'
import {
  approval,
  EMAIL,
  failed,
  ISSUE,
  issue,
  KEEP,
  REPOSITORY,
  repository,
  status,
  stop,
  TASK,
  task,
  working,
} from '../../gantry/ui/things'

const read = (...things: unknown[]) => gantryLinksReader.parse({ things }).things
const labels = (thing: GantryThing) => offerOf(thing).buttons.map(button => button.label)
const find = (thing: GantryThing, label: string) =>
  offerOf(thing).buttons.find(button => button.label === label) as GantryButton
const sureOf = (button: GantryButton) => ('act' in button ? button.sure : undefined)

describe('what the phone reads of Gantry', () => {
  it('is a task, an issue and a repository as they were sent', () => {
    const all = [task(), issue(), repository(), null]
    expect(read(...all)).toEqual(all)
  })

  it('passes over what it does not know, and keeps the place of the others', () => {
    expect(read({ kind: 'fleet' }, { ...issue(), later: 1 })).toEqual([null, issue()])
    const newer = task({ state: 'resting' as never, stop: null })
    expect(read(newer)[0]).toMatchObject({ state: 'other' })
    const decisions = ['approve', 'delegate'] as never
    expect(read(task({ stop: stop({ decisions }) }))[0]).toMatchObject({
      stop: { decisions: ['approve'] },
    })
  })

  it('shows nothing of a task whose question it cannot read', () => {
    expect(read(task({ stop: { id: 'stop-1' } as never }))).toEqual([null])
  })

  it('takes a state of the connection it does not know as none, and an odd answer as done', () => {
    expect(gantryStatusReader.parse(status({ state: 'paused' as never })).state).toBe('off')
    expect(gantryDoneReader.parse({ taskUrl: 'javascript:alert(1)' })).toEqual({ taskUrl: null })
  })
})

describe('what ends, starts or spends asks first', () => {
  it.each<[string, GantryThing, string]>([
    ['ending a task at work', working(), 'End the task'],
    ['ending one that waits', task(), 'End the task'],
    ['starting again', failed(), 'Start again'],
    ['a fix', issue(), 'Fix it'],
    ['an upgrade', repository(), 'Upgrade to 1.28.1'],
  ])('%s', (_, thing, label) => {
    expect(sureOf(find(thing, label))).toBeDefined()
  })

  it('more money, with the sum, and also where the sum is not known', () => {
    const known = approval({ spendsMore: true, moreMoney: '$10.00' })
    expect(sureOf(find(task({ stop: known }), 'Approve $10.00 more'))?.title).toContain('$10.00')
    // From a server before 0.38.0.
    const older = approval({ moreMoney: '$10.00' })
    expect(sureOf(find(task({ stop: older }), 'Approve $10.00 more'))).toBeDefined()
    const unknown = sureOf(
      find(task({ stop: approval({ spendsMore: true }) }), 'Approve more money')
    )
    expect(unknown?.title).toContain('spend more')
    expect(JSON.stringify(unknown)).not.toMatch(/\$|null|undefined/)
  })

  it('and a plain yes does not', () => {
    expect(sureOf(find(task({ stop: approval() }), 'Approve'))).toBeUndefined()
  })
})

describe('what is offered', () => {
  it('is nothing where Gantry lets this person do nothing, but for why', () => {
    const member = task({ stop: stop({ decisions: [], whyNot: null }) })
    expect(offerOf(member)).toEqual({ says: 'An admin can answer this.', buttons: [] })
    expect(labels(working({ canNote: false, canEnd: false }))).toEqual([])
  })

  it('answers the stop that was read', () => {
    const billing = find(task(), 'Billing (recommended)')
    expect('act' in billing && billing.act).toEqual({
      route: 'answer',
      body: {
        stopId: 'stop-1',
        answer: { decision: 'answer', answers: [{ questionId: 'email', text: 'Billing' }] },
      },
    })
  })

  it('takes an option or own words for each question, and knows which has none yet', () => {
    const questions = [EMAIL, KEEP]
    const given = { email: { option: 1, own: '' } }
    expect(answersOf(questions, given)).toEqual([
      { questionId: 'email', text: 'Delivery' },
      { questionId: 'keep', text: '' },
    ])
    const own = { ...given, keep: inOwnWords(' A month ') }
    expect(answersOf(questions, own)[1]?.text).toBe('A month')
  })

  it('leaves the options to the buttons where they fit on them', () => {
    expect(saidOf(task()).questions[0]?.options).toEqual([])
    const two = task({ stop: stop({ questions: [EMAIL, KEEP] }) })
    expect(saidOf(two).questions[0]?.options).toEqual(['Billing (recommended)', 'Delivery'])
  })
})

describe('when it asks', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('asks once for the links that come together, and each gets its own', async () => {
    const ask = vi.fn(async (urls: string[]) => urls.map(url => (url === TASK ? task() : null)))
    const load = thingLoader(ask)
    const all = Promise.all([TASK, ISSUE, REPOSITORY].map(load))
    await vi.runAllTimersAsync()
    expect(await all).toEqual([task(), null, null])
    expect(ask.mock.calls).toEqual([[[TASK, ISSUE, REPOSITORY]]])
  })

  it('counts only messages that rest on a screen nothing is over', () => {
    const onScreen = createOnScreen(100)
    const heard = vi.fn()
    onScreen.subscribe(heard)
    onScreen.show(['a', 'b'])
    vi.advanceTimersByTime(1000)
    // Before the list is where it opens.
    expect(onScreen.has('a')).toBe(false)
    onScreen.uncover(true)
    vi.advanceTimersByTime(50)
    onScreen.show(['c'])
    vi.advanceTimersByTime(100)
    expect(['a', 'b', 'c'].map(onScreen.has)).toEqual([false, false, true])
    onScreen.uncover(false)
    vi.advanceTimersByTime(100)
    expect(onScreen.has('c')).toBe(false)
  })
})
