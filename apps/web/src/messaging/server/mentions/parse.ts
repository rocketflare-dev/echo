import { splitMentions } from '@rocketflare/shared/mentions/index'

/** Who a text names, once each, and whether it says `@channel`. */
export function mentionsIn(body: string): { people: string[]; channel: boolean } {
  const parts = splitMentions(body)
  return {
    people: [...new Set(parts.flatMap(part => (part.kind === 'person' ? [part.userId] : [])))],
    channel: parts.some(part => part.kind === 'channel'),
  }
}
