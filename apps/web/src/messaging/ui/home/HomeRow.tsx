/** One line of Home: who, where, when, how the message starts and why it is there. */
import { formatDateTime } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelTitle } from '@rocketflare/shared/channels/names'
import type { HomeItem, HomeKind } from '@rocketflare/shared/home/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { useEffect, useRef } from 'react'
import { Link } from 'react-router'
import { useChannel, useChannelList } from '../channels/hooks/useChannels'
import { avatarOf, personName } from '../channels/names'
import { EmojiText } from '../custom-emoji/EmojiImage'
import { PersonAvatar } from '../people/PersonAvatar'

const WHY: Record<HomeKind, string> = {
  promise: 'You said you would',
  waiting: 'No answer yet',
  asked: 'Asks you',
  mention: 'Mentions you',
  direct: 'Unread message',
}
/** How long Undo stays. */
export const UNDO_MS = 10_000

function placeName(channel: Channel, author: string) {
  const title = channelTitle(channel)
  if (channel.kind !== 'dm') return `# ${title}`
  return title === author ? 'Direct message' : `Direct message with ${title}`
}

/** A conversation the reader's list does not hold: a public channel they are not in, or Echo's. */
function Elsewhere({ id, author }: { id: string; author: string }) {
  const channel = useChannel(id).data
  return channel ? placeName(channel, author) : 'A conversation'
}

export function Place({ id, author }: { id: string; author: string }) {
  const list = useChannelList().data
  if (!list) return null
  const channel = list.items.find(one => one.id === id)
  return channel ? placeName(channel, author) : <Elsewhere id={id} author={author} />
}

export function HomeRow({
  item,
  error,
  onDone,
}: {
  item: HomeItem
  error?: string
  onDone: () => void
}) {
  const author = item.author ? personName(item.author) : 'Echo'
  return (
    <li className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-3 gap-y-2 py-3 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:items-center">
      <span className="self-start">
        {item.author && <PersonAvatar person={avatarOf(item.author)} size="sm" />}
      </span>
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-muted text-xs">
          <span className="font-semibold text-base-content text-sm">{author}</span>
          <span>
            <Place id={item.channelId} author={author} />
          </span>
          <time className="tabular-nums">{formatDateTime(item.sentAt)}</time>
        </p>
        <p className="line-clamp-2 break-words">
          <EmojiText text={item.text} />
        </p>
        <p className="text-muted text-xs">{WHY[item.kind]}</p>
        {error && (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        )}
      </div>
      <div className="col-start-2 flex gap-2 sm:col-start-3">
        <Link to={messageHref(item)} className="btn btn-sm pointer-coarse:min-h-11">
          Open
        </Link>
        <button
          type="button"
          className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
          onClick={onDone}
        >
          Done
        </button>
      </div>
    </li>
  )
}

export function UndoLine({
  saving,
  error,
  onUndo,
  onExpire,
}: {
  saving: boolean
  error?: string
  onUndo: () => void
  onExpire: () => void
}) {
  const expire = useRef(onExpire)
  expire.current = onExpire
  useEffect(() => {
    if (saving || error) return
    const timer = setTimeout(() => expire.current(), UNDO_MS)
    return () => clearTimeout(timer)
  }, [saving, error])
  return (
    <li className="flex flex-wrap items-center gap-2 py-3 text-muted text-sm">
      <span role="status">Done.</span>
      <button
        type="button"
        className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
        disabled={saving}
        onClick={onUndo}
      >
        Undo
      </button>
      {error && (
        <span role="alert" className="text-error">
          {error}
        </span>
      )}
    </li>
  )
}
