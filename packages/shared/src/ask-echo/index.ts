/**
 * Ask Echo's and @echo's switch: the `ask-echo` domain, shared half. An organisation turns both off in
 * Settings, Domains. While it is off, the person's conversation with Echo cannot be opened, and Echo
 * answers nobody. What Echo is: `../at-echo`.
 */
import type { SharedDomain } from '@rocketflare/kit-contracts/plugins/types'

export const ASK_ECHO_ID = 'ask-echo'

export const askEchoShared = {
  id: ASK_ECHO_ID,
  label: 'Ask Echo',
} as const satisfies SharedDomain
