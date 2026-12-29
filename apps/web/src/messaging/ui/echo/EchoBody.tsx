import { BookOpenIcon, DocumentTextIcon, LockClosedIcon } from '@heroicons/react/24/outline'
import { entityPath } from '@rocketflare/kit-contracts/ai/knowledge-facts'
import { ECHO_NAME, type EchoReply } from '@rocketflare/shared/at-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { PRIVATE_NOTE } from '@rocketflare/shared/echo-tools/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { ECHO_ASKS, echoSays, spentWords, usedWords } from '@rocketflare/shared/messages/words'
import { messageHref } from '@rocketflare/shared/search/index'
import { useState } from 'react'
import { Link } from 'react-router'
import { ChannelIcon } from '../channels/ChannelIcon'
import { useChannelList } from '../channels/hooks/useChannels'
import { JudgeEarlier } from '../earlier-answers/JudgeEarlier'
import { useIsGuest } from '../guests/useIsGuest'
import { MessageText } from '../mentions/MessageText'
import { AskCard } from './AskCard'
import { EchoSteps } from './EchoSteps'
import { EchoWorking } from './EchoWorking'
import { ShowButton } from './ShowButton'
import { StopButton } from './StopButton'

/** Links to the messages and documents an answer came from. Two messages from one place are numbered apart. */
function Sources({
  sources,
  documents,
  channel,
}: {
  sources: EchoReply['sources']
  documents: NonNullable<EchoReply['documents']>
  channel: Pick<Channel, 'id' | 'kind' | 'pictureUrl'>
}) {
  // A private source is one the reader is in, so their own list knows it wants a lock.
  const mine = useChannelList().data?.items
  const guest = useIsGuest()
  // A guest opens only their own conversations, and no document.
  if (guest) {
    sources = sources.filter(
      one => one.channelId === channel.id || mine?.some(held => held.id === one.channelId)
    )
    documents = []
  }
  if (!sources.length && !documents.length) return null
  const known = (id: string) => (id === channel.id ? channel : mine?.find(one => one.id === id))
  const names = sources.map(source => source.channelName ?? 'Direct message')
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-3 pt-1">
      <span>Sources</span>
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
                {source.channelName !== null && (
                  <ChannelIcon
                    kind={known(source.channelId)?.kind ?? 'public'}
                    pictureUrl={known(source.channelId)?.pictureUrl}
                  />
                )}
                {name}
                {same && ` (${nth})`}
              </Link>
            </li>
          )
        })}
        {documents.map(({ id, title }) => (
          <li key={id} className="min-w-0">
            <Link
              to={`/documents/${id}`}
              className="inline-flex max-w-full items-center gap-1 text-link underline-offset-2 hover:underline pointer-coarse:min-h-11"
            >
              <DocumentTextIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

/** What it kept facts about, each a link to where they can be corrected. */
function KeptLinks({ kept }: { kept: NonNullable<EchoReply['kept']> }) {
  if (!kept.length) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 pt-1 pl-9 text-xs">
      <span className="text-muted">See or correct</span>
      <ul aria-label="See or correct what was kept" className="contents">
        {kept.map(({ type, id, name }) => (
          <li key={id} className="min-w-0">
            <Link
              to={entityPath(type, id)}
              className="inline-flex max-w-full items-center gap-1 text-link underline-offset-2 hover:underline pointer-coarse:min-h-11"
            >
              <BookOpenIcon aria-hidden="true" className="size-3.5 shrink-0" />
              <span className="truncate">{name}</span>
            </Link>
          </li>
        ))}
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
  channel: Pick<Channel, 'id' | 'kind' | 'pictureUrl'>
}) {
  const state = message.echo?.state
  const thinking = state === 'thinking'
  const privateTo = message.echo?.privateTo
  const ask = message.echo?.ask
  const used = usedWords(message.echo?.services)
  const spent = spentWords(message.echo?.spent)
  // Only an answer that arrived while this was on screen is said aloud again.
  const [waited] = useState(thinking)
  const guest = useIsGuest()
  return (
    <>
      <div role="status">
        {thinking ? (
          <EchoWorking messageId={message.id} />
        ) : (
          waited && (
            <span className="sr-only">
              {ask ? ECHO_ASKS : `${ECHO_NAME} has replied: ${echoSays(message).slice(0, 200)}`}
            </span>
          )
        )}
      </div>
      {thinking && <EchoSteps messageId={message.id} />}
      {thinking && message.echo?.mayStop && (
        <div className="pt-1 pl-9">
          <StopButton message={message} />
        </div>
      )}
      {privateTo?.mine && !thinking && (
        <div className="flex flex-wrap items-center gap-1 pl-9 text-muted text-xs">
          <LockClosedIcon aria-hidden="true" className="size-3.5" />
          <span>{PRIVATE_NOTE}</span>
          {state === 'answered' && <ShowButton message={message} kind={channel.kind} />}
        </div>
      )}
      {!thinking && message.body && (
        <div
          className={`message-text whitespace-pre-wrap break-words pl-9 text-sm ${privateTo && !privateTo.mine ? 'text-muted italic' : ''}`}
        >
          <MessageText links body={message.body} mentions={message.mentions} />
        </div>
      )}
      {ask && <AskCard key={ask.id} message={message} ask={ask} />}
      {/* What was kept is corrected in the Knowledge base, which no guest opens. */}
      {!guest && state === 'answered' && <KeptLinks kept={message.echo?.kept ?? []} />}
      {/* One line where it fits: what it used and came from, and what it cost at the right. */}
      {(used || spent || state === 'answered') && !thinking && (
        <div className="flex flex-wrap items-center gap-x-3 pl-9 text-muted text-xs">
          {used && <span className="pt-1">{used}</span>}
          {state === 'answered' && (
            <Sources
              sources={message.echo?.sources ?? []}
              documents={message.echo?.documents ?? []}
              channel={channel}
            />
          )}
          {spent && (
            <span
              className="ml-auto whitespace-nowrap pt-1 tabular-nums"
              title={`${message.echo?.spent?.tokens.toLocaleString()} tokens`}
            >
              {spent}
            </span>
          )}
        </div>
      )}
      {message.echo?.mayJudge && <JudgeEarlier message={message} />}
    </>
  )
}
