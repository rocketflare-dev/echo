/** Which company's people join which workspace when they sign in (docs/design/02-shape.md). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import {
  JOINING_ID,
  joiningShared,
  WORKSPACE_DOMAIN_SUBJECT,
} from '@rocketflare/shared/joining/index'
import { addressJoining } from './server/placement'
import { joiningRouter } from './server/routes'

export const joining = defineDomain({
  id: JOINING_ID,
  shared: joiningShared,
  mounts: [['/api/joining', joiningRouter]],
  addressJoining,
  unscopedAllowlist: {
    'src/joining/server/placement.ts':
      'sign-in and approval: the person has no workspace chosen yet, and a domain is looked up and claimed across all of them; every write names the one tenant',
  },
  grants: {
    owner: can => can('manage', WORKSPACE_DOMAIN_SUBJECT),
    admin: can => can('manage', WORKSPACE_DOMAIN_SUBJECT),
  },
})
