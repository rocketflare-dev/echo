/** Ask Echo's and @echo's one switch, in Settings, Domains (docs/app/chat.md). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import { ASK_ECHO_ID, askEchoShared } from '@rocketflare/shared/ask-echo/index'
import { factTypes } from './server/facts'

export const askEcho = defineDomain({
  id: ASK_ECHO_ID,
  shared: askEchoShared,
  knowledgeEntityTypes: factTypes,
  // The assistant's chat opens only where this domain does: read by `src/api/index.ts` and ⌘K's
  // chats, neither of which may import a domain.
  extensions: { 'app.chat-door': [true] },
})
