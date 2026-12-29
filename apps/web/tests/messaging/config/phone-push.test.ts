/** What a tapped notification opens in the Android app: `apps/mobile/src/notifications/opened.ts`. */
import { openMessagePath } from '@rocketflare/shared/notifications/index'
import { describe, expect, it } from 'vitest'
import { nextStep, openedOf } from '../../../../mobile/src/notifications/opened'

const here = crypto.randomUUID()
const there = crypto.randomUUID()

describe('a tapped notification', () => {
  it('R2: opens the message it was sent with', () => {
    const path = '/channels/7?thread=8&message=9'
    expect(openedOf(openMessagePath(here, path))).toEqual({ tenantId: here, path })
  })

  it('opens nothing for an address that is not ours', () => {
    for (const to of ['https://evil.test/', '//evil.test', '/\\evil.test', 'javascript:1', '']) {
      expect(openedOf(openMessagePath(here, to))).toBeNull()
    }
    expect(openedOf(`https://evil.test/open/${here}?to=%2Fchannels`)).toBeNull()
    expect(openedOf('/channels/7')).toBeNull()
  })

  it('changes workspace first, and drops one for a workspace they have left', () => {
    const opened = { tenantId: there, path: '/channels/7' }
    expect(nextStep(opened, { tenantId: there, tenantIds: [here, there] })).toBe('open')
    expect(nextStep(opened, { tenantId: here, tenantIds: [here, there] })).toBe('change')
    expect(nextStep(opened, { tenantId: here, tenantIds: [here] })).toBe('drop')
  })
})
