/** Ask Echo's and @echo's one switch, in Settings, Domains (docs/app/chat.md). */
import { defineDomain } from '@rocketflare/kit-sdk/domain'
import { ASK_ECHO_ID, askEchoShared } from '@rocketflare/shared/ask-echo/index'

export const askEcho = defineDomain({ id: ASK_ECHO_ID, shared: askEchoShared })
