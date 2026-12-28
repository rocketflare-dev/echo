import { definePublic } from '@rocketflare/kit-sdk/auth'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'

/** What facts are kept about. */
export { factTypes } from './server/facts'

/** Refuses (`DomainUnavailableError`) where the organisation has turned Ask Echo off. */
export const assertEchoOn = definePublic(ASK_ECHO_ID, async () => true as const)
