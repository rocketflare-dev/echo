import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID, askEchoShared } from '@rocketflare/shared/ask-echo/index'
import { RobotOutlineIcon } from './robot'

/** It opens a direct message (`messaging/ui`), so it takes what messaging's pages take. */
const CONVERSATIONS: NavGuard = [
  { domain: 'messaging' },
  { action: 'read', subject: 'MessagingChannel' },
]

// This is the conversation's row in the panel, after Mentions. The assembly hides it where the domain is off.
export const askEchoUi = defineDomainUi({
  id: ASK_ECHO_ID,
  shared: askEchoShared,
  routes: [],
  nav: [
    {
      after: 'home',
      items: [{ to: '/ask-echo', label: 'Ask Echo', icon: RobotOutlineIcon, guard: CONVERSATIONS }],
    },
  ],
})
