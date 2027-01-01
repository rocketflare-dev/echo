/**
 * Connecting Gantry in the phone's browser. Its sign-in ends on a page of Echo's that wants the session it began
 * with, and a page in this app cannot hold on to it: another site opens in the browser. So all of it happens there.
 */
import { useMobile } from '@rocketflare/plugin-mobile/native'
import { GANTRY_ID } from '@rocketflare/shared/gantry/index'
import * as WebBrowser from 'expo-web-browser'
import { say } from '../conversation/say'

/** The account page's own connections, at Gantry. */
const PAGE = `/profile?tab=service-${GANTRY_ID}`

export function useConnect() {
  const { api } = useMobile()
  return () =>
    say(
      'Connect Gantry in your browser',
      'This opens your connections in Echo on the web. Sign in there if it asks, connect Gantry, then come back to the app.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Open the browser',
          onPress: () =>
            void WebBrowser.openBrowserAsync(api.origin + PAGE).catch(() =>
              say('No browser opened', 'Open Echo on the web, then Profile, My connections.')
            ),
        },
      ]
    )
}
