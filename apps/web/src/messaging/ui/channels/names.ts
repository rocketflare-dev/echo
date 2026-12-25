import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Channel, Person } from '@rocketflare/shared/channels/index'

export const personName = (person: Person) => person.name?.trim() || person.email

/** A channel by its name, a direct message by the other people in it. Only what the server sent. */
export function channelTitle(channel: Channel): string {
  if (channel.withEcho) return ECHO_NAME
  if (channel.kind !== 'dm') return channel.name ?? ''
  return channel.people.map(personName).join(', ') || 'No one else'
}

export const avatarOf = (person: Person) => ({
  id: person.id,
  name: personName(person),
  avatarUrl: person.avatarUrl,
})
