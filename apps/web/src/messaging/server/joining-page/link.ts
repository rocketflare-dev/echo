/**
 * What a community channel's page means to sign-in (kit-core's `linkJoining`): a link asked for there brings
 * someone new into the channel's workspace as a guest. kit-core writes the membership and holds every refusal
 * (`identity/address-joining.ts`).
 */
import type { AnyServerDomain } from '@rocketflare/kit-sdk/plugin-types'
import { GUEST_ROLE } from '@rocketflare/shared/guests/index'
import { slugOfPath } from '@rocketflare/shared/joining-page/index'
import { findPage } from './find'

export const linkJoining: NonNullable<AnyServerDomain['linkJoining']> = {
  async place(db, { returnTo }) {
    const slug = slugOfPath(returnTo)
    const page = slug ? await findPage(db, slug) : null
    if (!page) return null
    // Closed or full, nobody is added.
    return { join: page.tenantId, role: page.state === 'open' ? GUEST_ROLE : null }
  },
}
