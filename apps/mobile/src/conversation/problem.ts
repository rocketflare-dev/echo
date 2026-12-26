import { messageOf, OfflineError } from '@rocketflare/plugin-mobile/native'
import { ZodError } from 'zod'
import { NewerThanApp } from '../server/read'

/** What this app does not know. The web page does. */
export const isNewer = (error: unknown) =>
  error instanceof NewerThanApp || error instanceof ZodError || error instanceof SyntaxError

/** Why something did not load, in words. */
export function problemOf(error: unknown, what = 'It is'): string {
  if (error instanceof OfflineError)
    return `${what} not saved on this phone. Check your connection, then try again.`
  if (isNewer(error)) return 'This version of the app cannot read it. It opens on the web page.'
  return messageOf(error)
}
