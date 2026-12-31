import { GlobeAltIcon } from '@heroicons/react/24/outline'
import { defineDomainUi } from '@rocketflare/kit-sdk/ui-wiring'
import { FLING_ENTITY, FLING_ID, flingShared } from '@rocketflare/shared/fling/index'
import { FlingCards } from './cards/FlingCards'
import { FLING_GUARD, FLINGS_PATH } from './guard'
import { flingKeys } from './query-keys'
import { useHiddenNav } from './useHiddenNav'

export const flingUi = defineDomainUi({
  id: FLING_ID,
  shared: flingShared,
  routes: [
    { path: FLINGS_PATH, load: () => import('./FlingsPage'), guard: FLING_GUARD },
    {
      path: `${FLINGS_PATH}/:name`,
      tier: 'workspace',
      load: () => import('./FlingPage'),
      guard: FLING_GUARD,
    },
  ],
  nav: [
    {
      after: 'knowledge',
      items: [{ to: FLINGS_PATH, label: 'Flings', icon: GlobeAltIcon, guard: FLING_GUARD }],
    },
  ],
  queryKeys: { [FLING_ENTITY]: flingKeys },
  extensions: {
    // Paths the panel leaves out (`ui/shell/EchoPanel.tsx`).
    'nav.hidden': [useHiddenNav],
    // Under a message, for the links in it (`messaging/ui/messages/components/LinkCards.tsx`).
    'messages.link-cards': [FlingCards],
  },
})
