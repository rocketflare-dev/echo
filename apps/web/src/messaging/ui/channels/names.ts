import type { Person } from '@rocketflare/shared/channels/index'
import { personName } from '@rocketflare/shared/channels/names'

export { channelTitle, personName } from '@rocketflare/shared/channels/names'

export const avatarOf = (person: Person) => ({
  id: person.id,
  name: personName(person),
  avatarUrl: person.avatarUrl,
})
