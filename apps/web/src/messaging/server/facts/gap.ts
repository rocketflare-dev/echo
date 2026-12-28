/** Where one conversation in a channel ends and the next begins: a pause of `QUIET_MINUTES`. */
import { QUIET_MINUTES } from '@rocketflare/shared/pause-reading/index'

export const QUIET_MS = QUIET_MINUTES * 60_000
type Said = { at: Date }

export const apart = (earlier: Said, later: Said) =>
  later.at.getTime() - earlier.at.getTime() >= QUIET_MS

/** The first of them, up to a pause. */
export function untilGap<T extends Said>(said: readonly T[]): T[] {
  const at = said.findIndex((one, i) => i > 0 && apart(said[i - 1] as T, one))
  return at < 0 ? [...said] : said.slice(0, at)
}

/** The last of them, back to a pause. */
export function sinceGap<T extends Said>(said: readonly T[]): T[] {
  let at = said.length - 1
  while (at > 0 && !apart(said[at - 1] as T, said[at] as T)) at--
  return said.slice(Math.max(at, 0))
}
