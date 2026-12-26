/** The routes the engine opens. The app's `src/app/` has a file for each. */
import { type Href, router } from 'expo-router'
import { Linking } from 'react-native'
import type { MobileConfig } from './config'
import { routeLink } from './links'

export const openWeb = (path: string) => router.push({ pathname: '/web', params: { path } } as Href)

export const openDecision = (run: string, interrupt: string) =>
  router.push({ pathname: '/approval/[run]', params: { run, interrupt } } as Href)

/** `new` starts one. */
export const openConversation = (id: string) =>
  router.push({ pathname: '/conversation/[id]', params: { id } } as Href)

/** Follow a link from a page or a message to wherever it belongs. */
export function openLink(link: string, config: MobileConfig) {
  const target = routeLink(link, config)
  if (target.to === 'native') {
    // Pushing a tab would open a second set of tabs over the first.
    if (target.href.startsWith('/(tabs)/')) router.dismissTo(target.href as Href)
    else router.push(target.href as Href)
  }
  if (target.to === 'web') openWeb(target.path)
  else if (target.to === 'browser') Linking.openURL(target.url).catch(() => {})
}
