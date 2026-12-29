/** What `@words`, `#words` and `:words` at the caret could mean. */
import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { emojiToken } from '@rocketflare/shared/custom-emoji/index'
import { type MentionOption, mentionOptions } from '@rocketflare/shared/mentions/options'
import { type EmojiList, findEmoji } from '@rocketflare/shared/reactions/names'
import type { EditorState } from '@tiptap/pm/state'
import { useEffect, useState } from 'react'
import { channelHref } from '../channels/channel-link'
import {
  useBrowseChannels,
  useChannelList,
  useChannelMembers,
  usePeople,
} from '../channels/hooks/useChannels'
import { matchingEmoji } from '../custom-emoji/PickerSection'
import { useCustomEmoji } from '../custom-emoji/useCustomEmoji'
import { useIsGuest } from '../guests/useIsGuest'
import { readyEmoji } from './schema'

/** What of a channel decides who can be named in it. */
export type MentionChannel = Pick<
  Channel,
  'id' | 'kind' | 'canMentionChannel' | 'withEcho' | 'guestIds' | 'community'
>

/** The words the caret is at the end of, and where their `@`, `#` or `:` is. */
export interface Query {
  sign: '@' | '#' | ':'
  from: number
  q: string
}

export type Option =
  | ({ kind: 'mention'; id: string } & MentionOption)
  | { kind: 'channel'; id: string; href: string; label: string; disabled: false }
  | { kind: 'emoji'; id: string; emoji: string; label: string; disabled: false }

export function queryAt({ selection, schema }: EditorState): Query | null {
  const { $from, empty, from } = selection
  if (!empty || $from.parent.type.spec.code || !$from.parent.isTextblock) return null
  if (schema.marks.code?.isInSet($from.marks())) return null
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
  const match =
    /(?:^|[\s(])(@)((?:[^@\s\ufffc][^@\n\ufffc]{0,30})?)$/.exec(before) ??
    /(?:^|[\s(])(#)([\p{L}\p{N}_-]{0,80})$/u.exec(before) ??
    /(?:^|[\s(\ufffc])(:)([a-z0-9_+-]{2,50})$/i.exec(before)
  if (!match) return null
  const q = match[2] ?? ''
  return { sign: match[1] as Query['sign'], from: from - q.length - 1, q }
}

const EMOJI_SHOWN = 8
const CHANNELS_SHOWN = 8

const withGuest = (detail: string | null, guest?: boolean) =>
  guest ? [detail, 'Guest'].filter(Boolean).join(', ') : detail

/**
 * The channels `#words` could mean: public ones, never a private one. Where people from outside read, only the
 * community channels the writer is in, so nobody outside is told the name of one they may not open.
 */
function useChannelOptions(channel: MentionChannel, q: string | null) {
  const guest = useIsGuest()
  const outsiders = guest || channel.community === true || !!channel.guestIds?.length
  const words = (q ?? '').toLowerCase()
  const found = useBrowseChannels(words, 1, q !== null && !outsiders)
  const own = useChannelList(q !== null && outsiders)
  const all = outsiders
    ? (own.data?.items ?? []).filter(one => one.community)
    : (found.data?.items ?? [])
  const options = all
    // The last answer stands until the next is here.
    .flatMap(({ id, name }) => (name?.toLowerCase().includes(words) ? [{ id, name }] : []))
    .sort(
      (a, b) =>
        Number(b.name.toLowerCase().startsWith(words)) -
        Number(a.name.toLowerCase().startsWith(words))
    )
    .slice(0, CHANNELS_SHOWN)
    .map(
      ({ id, name }): Option => ({
        kind: 'channel',
        id,
        href: channelHref(id),
        label: `#${name}`,
        disabled: false,
      })
    )
  return { options, loading: outsiders ? own.isFetching : found.isFetching }
}

/** The workspace's own that start with the words first, then standard ones, then those that only hold them. */
function emojiOptions(
  q: string,
  standard: EmojiList | undefined,
  own: readonly { name: string }[]
): Option[] {
  const option = (emoji: string, label: string): Option => ({
    kind: 'emoji',
    id: emoji,
    emoji,
    label,
    disabled: false,
  })
  const found = matchingEmoji(own, q).map(one => one.name)
  const starts = found.filter(name => name.startsWith(q.toLowerCase()))
  const workspace = (names: string[]) =>
    names.map(name => option(emojiToken(name), emojiToken(name)))
  return [
    ...workspace(starts),
    ...(standard ? findEmoji(standard, q, EMOJI_SHOWN) : []).map(one =>
      option(one.emoji, `:${one.names[0]}:`)
    ),
    ...workspace(found.filter(name => !starts.includes(name))),
  ].slice(0, EMOJI_SHOWN)
}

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
  const channels = useChannelOptions(channel, query?.sign === '#' ? query.q : null)
  const [emoji, setEmoji] = useState<EmojiList>()
  const wantsEmoji = query?.sign === ':'
  useEffect(() => {
    if (wantsEmoji && !emoji) void readyEmoji().then(setEmoji)
  }, [wantsEmoji, emoji])
  const own = useCustomEmoji(wantsEmoji).data?.items

  if (!query) return { options: [], loading: false }
  if (query.sign === '#') return channels
  if (query.sign === ':')
    return { options: emojiOptions(query.q, emoji, own ?? []), loading: false }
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
