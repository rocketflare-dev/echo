/**
 * App edit (Echo). `AddedRole.membersInvite`: only a confined role nobody else gives may carry it, and the
 * organisation's own invitation routes' services refuse to give it (`org/member-invitations.ts` does).
 */
import { buildRoleContracts } from '@rocketflare/kit-contracts/registry/roles'
import { describe, expect, it } from 'vitest'
import { bulkInviteAs, inviteMemberAs } from '../../src/org/invitation-admin'
import { checkMatrix, kitRoles, withAppRoles } from '../../src/permissions/internal'

const OUTSIDER = {
  label: 'Outsider',
  rank: 50,
  like: 'member',
  confinedTo: ['/api/cases'],
  membersInvite: true,
} as const

describe('a role members invite to', () => {
  it('is a confined role with invite: false, or the app does not start', () => {
    const declared = (decl: object) => () => buildRoleContracts({ outsider: decl as never })
    expect(declared({ ...OUTSIDER, invite: false })).not.toThrow()
    expect(declared(OUTSIDER)).toThrow(/membersInvite/)
    expect(declared({ ...OUTSIDER, invite: false, confinedTo: undefined })).toThrow(/membersInvite/)
  })

  it('is given by no invitation of the organisation’s own, one or many', async () => {
    const roles = checkMatrix(
      withAppRoles(
        kitRoles,
        buildRoleContracts({ outsider: { ...OUTSIDER, invite: false } as never })
      )
    )
    // Refused before anything is read: the ability is all the rest of these deps holds.
    const deps = { auth: { ability: { can: () => true }, roles } } as never
    const refusal = { statusCode: 403, code: 'member_invited_role' }
    await expect(
      inviteMemberAs(deps, { email: 'a@example.test', role: 'outsider' as never })
    ).rejects.toMatchObject(refusal)
    await expect(
      bulkInviteAs(deps, { emails: ['a@example.test'], role: 'outsider' as never })
    ).rejects.toMatchObject(refusal)
  })
})
