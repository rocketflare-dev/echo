import { openedBy } from '@rocketflare/plugin-mobile/native'
import { mobile } from '../../mobile.config'

/** Every link that opens the app passes here before the router sees it. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  return openedBy(path, mobile)
}
