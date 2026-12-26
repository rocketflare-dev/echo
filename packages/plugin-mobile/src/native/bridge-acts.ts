import { Linking, Platform, Share } from 'react-native'
import type { BridgeActs } from './bridge'
import { routeLink } from './links'

/** What a page's calls do on a phone. `onUnread` reads the inbox count from the server again. */
export const bridgeActs = (onUnread: () => void): BridgeActs => ({
  async share({ title, text, url }) {
    // Android's sheet takes text only, so an address goes in it.
    const content =
      Platform.OS === 'ios' && url
        ? { title, message: text, url }
        : { title, message: [text, url].filter(Boolean).join('\n') }
    const { action } = await Share.share(content, { dialogTitle: title })
    return action === Share.dismissedAction ? 'cancelled' : null
  },
  async openExternal({ url }) {
    // No origin is "ours" here: the page asked for the browser, even for a page of the app.
    const target = routeLink(url, { origin: 'https://none.invalid', nativeRoutes: {} })
    if (target.to !== 'browser') return 'refused'
    await Linking.openURL(target.url)
    return null
  },
  async badge() {
    onUnread()
    return null
  },
})
