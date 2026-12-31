/** Fling in Echo: each person's own flings, by their own connection (docs/app/fling.md). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import { FLING_ID, FLING_SUBJECT, flingShared } from '@rocketflare/shared/fling/index'
import { flingIntegration } from './server/integration'
import { flingRouter } from './server/routes'
import { flingSearchList } from './server/search'

export const fling = defineDomain({
  id: FLING_ID,
  shared: flingShared,
  dependsOn: ['desktop', 'messaging'],
  mounts: [['/api/fling', flingRouter]],
  integrations: [flingIntegration],
  searchLists: [flingSearchList],
  grants: {
    owner: can => can('read', FLING_SUBJECT),
    admin: can => can('read', FLING_SUBJECT),
    member: can => can('read', FLING_SUBJECT),
  },
})
