/** What a conversation is called, on the web and on a phone. Only what the server sent. */
import { ECHO_NAME } from '../at-echo/index'
import type { Channel, Person } from './index'

/** A guest is sent no email addresses, so somebody with no name has a word instead. */
export const personName = (person: Person) => person.name?.trim() || person.email || 'Unnamed'

/** A channel by its name, a direct message by the other people in it. */
export function channelTitle(channel: Channel): string {
  if (channel.withEcho) return ECHO_NAME
  if (channel.kind !== 'dm') return channel.name ?? ''
  return channel.people.map(personName).join(', ') || 'No one else'
}
