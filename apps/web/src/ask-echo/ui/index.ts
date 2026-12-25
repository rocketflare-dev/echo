import { defineDomainUi } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID, askEchoShared } from '@rocketflare/shared/ask-echo/index'

export const askEchoUi = defineDomainUi({ id: ASK_ECHO_ID, shared: askEchoShared, routes: [] })
