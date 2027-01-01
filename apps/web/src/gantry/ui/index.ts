import { defineDomainUi } from '@rocketflare/kit-sdk/ui-wiring'
import { GANTRY_ENTITY, GANTRY_ID, gantryShared } from '@rocketflare/shared/gantry/index'
import { GantryCards } from './cards/GantryCards'
import { gantryKeys } from './query-keys'

export const gantryUi = defineDomainUi({
  id: GANTRY_ID,
  shared: gantryShared,
  routes: [],
  queryKeys: { [GANTRY_ENTITY]: gantryKeys },
  extensions: {
    // Under a message, for the links in it or its card's own (`messaging/ui/messages/components/LinkCards.tsx`).
    'messages.link-cards': [GantryCards],
  },
})
