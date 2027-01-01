/** Gantry in Echo: its cards answered and its work started, each person by their own connection (docs/app/gantry.md). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import { GANTRY_ID, GANTRY_SUBJECT, gantryShared } from '@rocketflare/shared/gantry/index'
import { gantryIntegration } from './server/integration'
import { gantryRouter } from './server/routes'

export const gantry = defineDomain({
  id: GANTRY_ID,
  shared: gantryShared,
  mounts: [['/api/gantry', gantryRouter]],
  integrations: [gantryIntegration],
  grants: {
    owner: can => can('read', GANTRY_SUBJECT),
    admin: can => can('read', GANTRY_SUBJECT),
    member: can => can('read', GANTRY_SUBJECT),
  },
})
