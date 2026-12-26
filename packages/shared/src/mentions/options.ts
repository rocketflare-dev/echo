/** Who `@words` could mean, and what is said of someone it did not reach. Pure. */
import { ECHO_NAME } from '../at-echo/index'
import type { Channel, Person } from '../channels/index'
import { personName } from '../channels/names'
import type { Named } from './draft'
import { CHANNEL_MENTION_OPEN_MAX } from './index'

const SHOWN = 8

export interface MentionOption {
  /** A person's id, `echo` or `channel`. */
  target: string
  label: string
  detail: string | null
  disabled: boolean
}

const ECHO_OPTION: MentionOption = {
  target: 'echo',
  label: ECHO_NAME,
  detail: 'Assistant: answers here from past conversations',
  disabled: false,
}

/** Echo, then people, those in the channel first, then `@channel`. */
export function mentionOptions({
  q,
  me,
  channel,
  members,
  people,
  echo,
}: {
  q: string
  me: string | undefined
  channel: Pick<Channel, 'kind' | 'canMentionChannel'>
  /** `undefined` until the server has said who is in the channel: nobody is "not in it" before that. */
  members: readonly Person[] | undefined
  people: readonly Person[] | undefined
  /** Echo can be asked here. */
  echo: boolean
}): MentionOption[] {
  const wanted = q.toLowerCase()
  // Everyone is matched here too: until the server answers, `people` holds the last letter's answer,
  // and Enter would pick someone who was not typed.
  const matches = (p: Person) =>
    p.id !== me && `${p.name ?? ''} ${p.email}`.toLowerCase().includes(wanted)
  const memberIds = new Set((members ?? []).map(p => p.id))
  const inChannel = (members ?? []).filter(matches)
  const outside = members ? (people ?? []).filter(p => !memberIds.has(p.id) && matches(p)) : []
  const options: MentionOption[] = [
    ...inChannel.map(p => ({ person: p, note: null })),
    ...outside.map(p => ({ person: p, note: 'not in this channel' })),
  ]
    .slice(0, SHOWN)
    .map(({ person, note }) => ({
      target: person.id,
      label: personName(person),
      // The address tells two people of one name apart.
      detail: note ? `${person.email}, ${note}` : person.email,
      disabled: false,
    }))
  if (echo && ECHO_NAME.toLowerCase().startsWith(wanted)) options.unshift(ECHO_OPTION)
  if (channel.kind !== 'dm' && 'channel'.startsWith(wanted))
    options.push({
      target: 'channel',
      label: 'channel',
      detail: channel.canMentionChannel
        ? 'Everyone in this channel'
        : `In a channel of more than ${CHANNEL_MENTION_OPEN_MAX} people, only its creator, owners and admins can use it`,
      disabled: !channel.canMentionChannel,
    })
  return options
}

/** `Ann`, `Ann and Ben`, `Ann, Ben, and Cy`. Written out: a phone has no `Intl.ListFormat`. */
function listed(names: readonly string[]): string {
  if (names.length <= 2) return names.join(' and ')
  return `${names.slice(0, -1).join(', ')}, and ${names.at(-1)}`
}

/** Told to the author only: whom they mentioned who has not been reached. */
export const saysOutside = (people: readonly Named[]) =>
  `${listed(people.map(p => p.name?.trim() || 'Someone'))} ${people.length === 1 ? 'is' : 'are'} not in this channel, so this has not reached them.`
