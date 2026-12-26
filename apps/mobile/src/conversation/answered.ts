/** Echo's answers as they come, for a screen reader: only one that was waited for here. Pure. */
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { echoSays } from '@rocketflare/shared/messages/words'
import { aloud } from './spoken'

export const atWork = (messages: readonly Message[]): ReadonlySet<string> =>
  new Set(messages.filter(m => m.echo?.state === 'thinking' && !m.deletedAt).map(m => m.id))

/** What to say of those that were at work before and have ended since, a failure included. */
export function saysAnswered(before: ReadonlySet<string>, messages: readonly Message[]): string {
  const done = messages.find(
    m => before.has(m.id) && m.echo && m.echo.state !== 'thinking' && !m.deletedAt
  )
  return done ? `${ECHO_NAME} has replied: ${aloud(echoSays(done)).slice(0, 200)}` : ''
}
