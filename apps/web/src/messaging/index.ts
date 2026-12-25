/** Echo's own domain: channels, direct messages and what is said in them (docs/design/). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import {
  MESSAGING_CHANNEL_SUBJECT,
  MESSAGING_ID,
  messagingShared,
} from '@rocketflare/shared/messaging/index'
import { messagingRouter } from './server/routes'

export const messaging = defineDomain({
  id: MESSAGING_ID,
  shared: messagingShared,
  mounts: [['/api/messaging', messagingRouter]],
  // The same for every role but `support`, a visiting platform admin, who gets nothing: which channel a person may open is `server/access.ts`'s question.
  grants: {
    owner: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
    admin: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
    member: can => can(['read', 'create'], MESSAGING_CHANNEL_SUBJECT),
  },
})
