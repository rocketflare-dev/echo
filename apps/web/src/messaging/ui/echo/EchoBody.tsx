import { ECHO_NAME, type EchoReply } from '@rocketflare/shared/at-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { useState } from 'react'
import { Link } from 'react-router'
import { ChannelIcon } from '../channels/ChannelIcon'
import { useChannelList } from '../channels/hooks/useChannels'
import { plainText } from '../mentions/draft'
import { MessageText } from '../mentions/MessageText'

export const ECHO_WORKING = `${ECHO_NAME} is looking for an answer…`

/** What a screen reader and a list say of one of Echo's messages. */
export const echoSays = (message: Pick<Message, 'echo' | 'body' | 'mentions'>) =>
  message.echo?.state === 'thinking' ? ECHO_WORKING : plainText(message.body, message.mentions)

/** Links to the messages an answer came from. Two from one place are numbered apart. */
function Sources({
  sources,
  channel,
}: {
  sources: EchoReply['sources']
  channel: Pick<Channel, 'id' | 'kind'>
}) {
  // A private source is one the reader is in, so their own list knows it wants a lock.
  const mine = useChannelList().data?.items
  if (!sources.length) return null
  const kindOf = (id: string) =>
    id === channel.id ? channel.kind : (mine?.find(one => one.id === id)?.kind ?? 'public')
  const names = sources.map(source => source.channelName ?? 'Direct message')
  return (
    <div className="flex flex-wrap items-center gap-x-3 pt-1 pl-9 text-xs">
      <span className="text-muted">Sources</span>
      <ul aria-label="Sources" className="contents">
        {sources.map((source, i) => {
          const name = names[i] as string
          const same = names.filter(other => other === name).length > 1
          const nth = names.slice(0, i + 1).filter(other => other === name).length
          return (
            <li key={source.id}>
              <Link
                to={messageHref(source)}
                className="inline-flex items-center gap-1 text-link underline-offset-2 hover:underline pointer-coarse:min-h-11"
              >
                {source.channelName !== null && <ChannelIcon kind={kindOf(source.channelId)} />}
                {name}
                {same && ` (${nth})`}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** The words of one of Echo's messages: at work, answered with its sources, or why there is no answer. */
export function EchoBody({
  message,
  channel,
}: {
  message: Message
  channel: Pick<Channel, 'id' | 'kind'>
}) {
  const state = message.echo?.state
  const thinking = state === 'thinking'
  // Only an answer that arrived while this was on screen is said aloud again.
  const [waited] = useState(thinking)
  return (
    <>
      <div role="status">
        {thinking ? (
          <p className="flex items-center gap-2 pl-9 text-muted text-sm">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full bg-primary motion-safe:animate-pulse"
            />
            {ECHO_WORKING}
          </p>
        ) : (
          waited && (
            <span className="sr-only">
              {ECHO_NAME} has replied: {echoSays(message).slice(0, 200)}
            </span>
          )
        )}
      </div>
      {!thinking && (
        <p className="whitespace-pre-wrap break-words pl-9 text-sm">
          <MessageText links body={message.body} mentions={message.mentions} />
        </p>
      )}
      {state === 'answered' && <Sources sources={message.echo?.sources ?? []} channel={channel} />}
    </>
  )
}
