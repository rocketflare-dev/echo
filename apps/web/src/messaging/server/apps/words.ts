/**
 * What an app wrote, as it is kept. Tokens of ours in an app's words are only words: `<@channel>`, `<@echo>` and
 * an id reach nobody. Only `<@address>` of a person in the channel, in `text` and `card.text`, mentions them.
 */
import type { postSchema } from '@rocketflare/shared/apps/index'
import type { MessageCard } from '@rocketflare/shared/cards/index'
import { cardBody, keptCard, withoutTokens } from '@rocketflare/shared/cards/text'
import { personMention } from '@rocketflare/shared/mentions/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import type { z } from 'zod'

export type Written = z.output<typeof postSchema>

const TOKEN = /<@([^<>\s]{1,320})>/g

/** Where `<@…>` may name a person: what is in the angle brackets, in lower case. */
export const addressesIn = ({ text, card }: Written): string[] => [
  ...new Set(
    [text, card?.text].flatMap(words =>
      [...(words ?? '').matchAll(TOKEN)].flatMap(([, inner]) =>
        inner?.includes('@') ? [inner.toLowerCase()] : []
      )
    )
  ),
]

/**
 * With the marks of these people, by address, and every other token as words. One pass over what was written: what
 * is between two of their marks is made words by itself, and a mark is never looked at again.
 */
function marked(words: string, people: ReadonlyMap<string, string>): string {
  let result = ''
  let from = 0
  for (const match of words.matchAll(TOKEN)) {
    const id = people.get((match[1] ?? '').toLowerCase())
    if (!id) continue
    result += withoutTokens(words.slice(from, match.index)) + personMention(id)
    from = match.index + match[0].length
  }
  return result + withoutTokens(words.slice(from))
}

export function written(
  { text, card }: Written,
  people: ReadonlyMap<string, string>
): { body: string; card: MessageCard | null } {
  const above = text ? marked(text, people) : undefined
  if (!card) return { body: (above ?? '').slice(0, MESSAGE_BODY_MAX), card: null }
  const kept = keptCard(card, { above, text: card.text && marked(card.text, people) })
  return { body: cardBody(kept), card: kept }
}
