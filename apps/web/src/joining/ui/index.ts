import { UserPlusIcon } from '@heroicons/react/24/outline'
import { defineDomainUi } from '@rocketflare/kit-sdk/ui-wiring'
import {
  companyDomainOf,
  JOINING_ID,
  joiningShared,
  WORKSPACE_DOMAIN_SUBJECT,
} from '@rocketflare/shared/joining/index'
import { createElement, lazy, Suspense } from 'react'
import { joiningQueryKeys } from './query-keys'

// A settings tab takes a node, not a `load`, so its chunk is lazy by hand.
const AutoJoinSection = lazy(() => import('./settings/AutoJoinSection'))

export const joiningUi = defineDomainUi({
  id: JOINING_ID,
  shared: joiningShared,
  routes: [],
  settingsTabs: ({ can }) =>
    can('manage', WORKSPACE_DOMAIN_SUBJECT)
      ? [
          {
            id: 'joining',
            label: 'Joining',
            icon: createElement(UserPlusIcon, { className: 'w-4 h-4' }),
            group: 'People and access',
            content: createElement(Suspense, { fallback: null }, createElement(AutoJoinSection)),
          },
        ]
      : [],
  queryKeys: joiningQueryKeys,
  // The kit's approve dialog may not import a domain; it reads this key to say who will follow.
  extensions: { 'approval.company-domain': [companyDomainOf] },
})
