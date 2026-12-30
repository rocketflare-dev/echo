/** Who is active, as the phone app holds it. */

import { presenceKeys } from '@rocketflare/shared/messaging/query-keys'
import { type HeldPresence, heldOf, nextEnd, withoutEnded } from '@rocketflare/shared/presence/held'
import { MESSAGING_PRESENCE_ENTITY } from '@rocketflare/shared/presence/index'
import { QueryClient } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { takeEvent } from '../../../../mobile/src/conversations/live'
import { channelListReader, presenceReader } from '../../../../mobile/src/server/read'
import { idOf, ME } from './phone'

const ANN = idOf(1)
const mine = { hidden: false, status: null }
const nudge = (payload: object) => ({
  type: 'entity.changed',
  payload: { entity: MESSAGING_PRESENCE_ENTITY, ...payload },
})
const holding = () => {
  const queries = new QueryClient()
  queries.setQueryData<HeldPresence>(presenceKeys.list(), { mine, people: {} })
  return queries
}
const ann = (queries: QueryClient) =>
  queries.getQueryData<HeldPresence>(presenceKeys.list())?.people[ANN]

describe('who is active, on the phone', () => {
  it('takes one person from a live event, and asks again for any other', () => {
    const queries = holding()
    const person = { userId: ANN, activeFor: 60_000, status: null }
    expect(takeEvent(nudge({ person }), queries, ME)).toBe(true)
    expect(ann(queries)?.activeUntil).toBeGreaterThan(Date.now())
    expect(takeEvent(nudge({}), queries, ME)).toBe(false)
  })

  it('is away once the time has passed', () => {
    const held = heldOf({ mine, items: [{ userId: ANN, activeFor: 60_000, status: null }] })
    expect(withoutEnded(held, Date.now())).toBeNull()
    expect(withoutEnded(held, nextEnd(held))?.people[ANN]?.activeUntil).toBe(0)
  })

  it('still shows someone active whose status it cannot read', () => {
    const { items } = presenceReader.parse({
      mine,
      items: [{ userId: ANN, activeFor: 5, status: { picture: 'x' } }, { userId: 'nobody' }],
    })
    expect(items).toEqual([{ userId: ANN, activeFor: 5, status: null }])
  })
})

it('knows a community channel when the rest of it is newer than the app', () => {
  const channel = {
    id: ANN,
    kind: 'public',
    name: 'cooks',
    isMember: true,
    lastSeq: 1,
    lastReadSeq: 1,
  }
  const { items } = channelListReader.parse({ items: [{ ...channel, community: true }, channel] })
  expect(items.map(one => one.community)).toEqual([true, false])
})
