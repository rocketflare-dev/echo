import { formatDateTime } from '@rocketflare/kit-sdk/ui-kit'
import type { Message } from '@rocketflare/shared/messages/index'
import type { MessagePlace } from '@rocketflare/shared/threads/index'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChannelIcon } from '../channels/ChannelIcon'
import { personName } from '../channels/names'
import { echoSays } from '../echo/EchoBody'
import { AssistantLabel } from '../echo/EchoIdentity'
import { FileNames } from '../files/MessageFiles'
import { MessageText } from '../mentions/MessageText'
import { authorName } from '../messages/components/MessageRow'

/** A message in a list that mixes channels: where, who, when, the text, and a link to it. */
export function PlaceRow({
  channel,
  message,
  to,
  unread,
  note,
}: {
  channel: MessagePlace
  message: Message
  to: string
  unread: boolean
  note?: ReactNode
}) {
  const where =
    channel.kind === 'dm'
      ? channel.people.map(personName).join(', ') || 'No one else'
      : channel.name
  return (
    <li>
      <Link
        to={to}
        className="block rounded-md px-2 py-2 text-sm hover:bg-base-200 pointer-coarse:min-h-11"
      >
        <span className="flex flex-wrap items-center gap-x-2">
          <ChannelIcon kind={channel.kind} />
          <span className="font-medium">{where}</span>
          <span>{authorName(message)}</span>
          {message.echo && <AssistantLabel />}
          <time className="text-muted text-xs tabular-nums">
            {formatDateTime(message.createdAt)}
          </time>
          {unread && (
            <span className="flex items-center gap-1 font-semibold text-xs">
              <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />
              New
            </span>
          )}
        </span>
        <span className="line-clamp-3 whitespace-pre-wrap break-words">
          {message.deletedAt ? (
            'Message deleted'
          ) : message.echo?.state === 'thinking' ? (
            echoSays(message)
          ) : (
            <MessageText body={message.body} mentions={message.mentions} />
          )}
        </span>
        <FileNames files={message.files} />
        {note && <span className="block text-muted text-xs">{note}</span>}
      </Link>
    </li>
  )
}
