import { useMobile } from '@rocketflare/plugin-mobile/native'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'

/** Whether Echo can be asked: a workspace turns it off in Settings, Domains. */
export function useAsksEcho(): boolean {
  const { state } = useMobile()
  return state.status === 'signed-in' && (state.session.domains?.includes(ASK_ECHO_ID) ?? true)
}
