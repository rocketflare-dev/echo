import { SparklesIcon } from '@heroicons/react/24/outline'
import { defineDomainUi, type NavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID, askEchoShared } from '@rocketflare/shared/ask-echo/index'

/** The guard of the kit's chat page, which is what `/chat` is (`ui/App.tsx`). */
const CONVERSATIONS: NavGuard = { action: 'read', subject: 'Conversation' }

// This is the page's row in the panel, after Threads. The assembly hides it where the domain is off.
export const askEchoUi = defineDomainUi({
  id: ASK_ECHO_ID,
  shared: askEchoShared,
  routes: [],
  nav: [
    {
      after: 'home',
      items: [{ to: '/chat', label: 'Ask Echo', icon: SparklesIcon, guard: CONVERSATIONS }],
    },
  ],
})
