/** What `@words` and `:words` at the caret could mean. */
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { type MentionOption, mentionOptions } from '@rocketflare/shared/mentions/options'
import { type EmojiList, findEmoji } from '@rocketflare/shared/reactions/names'
import type { EditorState } from '@tiptap/pm/state'
import { useEffect, useState } from 'react'
import { useChannelMembers, usePeople } from '../channels/hooks/useChannels'
import { readyEmoji } from './schema'

/** What of a channel decides who can be named in it. */
export type MentionChannel = Pick<
  Channel,
  'id' | 'kind' | 'canMentionChannel' | 'withEcho' | 'guestIds'
>

/** The words the caret is at the end of, and where their `@` or `:` is. */
export interface Query {
  sign: '@' | ':'
  from: number
  q: string
}

export type Option =
  | ({ kind: 'mention'; id: string } & MentionOption)
  | { kind: 'emoji'; id: string; emoji: string; label: string; disabled: false }

export function queryAt({ selection, schema }: EditorState): Query | null {
  const { $from, empty, from } = selection
  if (!empty || $from.parent.type.spec.code || !$from.parent.isTextblock) return null
  if (schema.marks.code?.isInSet($from.marks())) return null
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  const match =
    /(?:^|[\s(])(@)((?:[^@\s\ufffc][^@\n\ufffc]{0,30})?)$/.exec(before) ??
    /(?:^|[\s(\ufffc])(:)([a-z0-9_+-]{2,30})$/i.exec(before)
  if (!match) return null
  const q = match[2] ?? ''
  return { sign: match[1] as Query['sign'], from: from - q.length - 1, q }
}

const EMOJI_SHOWN = 8

const withGuest = (detail: string | null, guest?: boolean) =>
  guest ? [detail, 'Guest'].filter(Boolean).join(', ') : detail

/** `loading`: the answer is for fewer letters than were typed. */
export function useSuggestions(
  channel: MentionChannel,
  query: Query | null,
  echo: boolean
): { options: Option[]; loading: boolean } {
  const { user } = useAuth()
  const people = query?.sign === '@'
  const members = useChannelMembers(channel.id, people)
  const found = usePeople(people ? query.q : '', people)
  const [emoji, setEmoji] = useState<EmojiList>()
  const wantsEmoji = query?.sign === ':'
  useEffect(() => {
    if (wantsEmoji && !emoji) void readyEmoji().then(setEmoji)
  }, [wantsEmoji, emoji])

  if (!query) return { options: [], loading: false }
  if (query.sign === ':')
    return {
      options: emoji
        ? findEmoji(emoji, query.q, EMOJI_SHOWN).map(one => ({
            kind: 'emoji',
            id: one.emoji,
            emoji: one.emoji,
            label: `:${one.names[0]}:`,
            disabled: false,
          }))
        : [],
      loading: false,
    }
  const options = mentionOptions({
    q: query.q,
    me: user?.id,
    channel,
    members: members.data?.items,
    people: found.data?.items,
    echo,
  })
  return {
    options: options.map(option => ({
      kind: 'mention',
      id: option.target,
      ...option,
      // With no address told (to a guest), nothing is left before the comma.
      detail: withGuest(
        option.detail?.replace(/^, /, '') || null,
        channel.guestIds?.includes(option.target)
      ),
    })),
    loading: members.isFetching || found.isFetching,
  }
}
