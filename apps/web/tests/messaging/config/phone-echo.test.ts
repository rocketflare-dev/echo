/** The phone app's @echo: at work, its answer, its failure, and where its sources lead. */
import type { Message } from '@rocketflare/shared/messages/index'
import { echoSays } from '@rocketflare/shared/messages/words'
import { expect, it } from 'vitest'
import { atWork, saysAnswered } from '../../../../mobile/src/conversation/answered'
import { idOf, message } from './phone'

const answer = (state: 'thinking' | 'answered' | 'failed', body: string, part = {}): Message =>
  message(2, { rootId: idOf(1), author: null, body, echo: { state, sources: [] }, ...part })

it('R3: Echo at work is said as such, and its answer is read out when it comes', () => {
  const working = [message(1), answer('thinking', '')]
  expect(echoSays(working[1] as Message)).toMatch(/looking for an answer/)
  const before = atWork(working)
  expect([...before]).toEqual([idOf(2)])
  expect(saysAnswered(before, working)).toBe('')
  expect(saysAnswered(before, [message(1), answer('answered', 'On Friday.')])).toBe(
    'Echo has replied: On Friday.'
  )
})

it('R3: a failure is said in its own words', () => {
  const before = atWork([answer('thinking', '')])
  const failed = [answer('failed', 'I could not answer. Ask me again.')]
  expect(saysAnswered(before, failed)).toBe('Echo has replied: I could not answer. Ask me again.')
})

it('R3: an answer that was there already, or was deleted, is not read out', () => {
  const done = [answer('answered', 'On Friday.')]
  expect(saysAnswered(new Set(), done)).toBe('')
  const deletedAt = new Date()
  expect(saysAnswered(new Set([idOf(2)]), [answer('answered', '', { deletedAt })])).toBe('')
  expect(atWork([answer('thinking', '', { deletedAt })]).size).toBe(0)
})
