/**
 * `/ask-echo/of/:userId`: one person's Ask Echo as they see it, for the workspace's owners to read and no more. It
 * is drawn from the owners' record (`@rocketflare/shared/echo-oversight`), never from the conversation.
 */
import { ArrowLeftIcon } from '@heroicons/react/24/outline'
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Person } from '@rocketflare/shared/channels/index'
import { follows, sameDay } from '@rocketflare/shared/messages/grouping'
import { Fragment, type ReactNode, useCallback, useMemo } from 'react'
import { Link, useParams, useSearchParams } from 'react-router'
import { ColumnHeader } from '../channels/ColumnHeader'
import { NotThere } from '../channels/NotThere'
import { AssistantLabel, EchoAvatar } from '../echo/EchoIdentity'
import { MessageText } from '../mentions/MessageText'
import { DayLine } from '../messages/components/DayLine'
import { MessageRow } from '../messages/components/MessageRow'
import { SidePanel } from '../SidePanel'
import { asThread, type Recorded, type RecordedThread } from './record'
import { useRecord } from './useOversight'

const SETTINGS = '/settings?tab=ask-echo'
/** Nothing can be done to a message here: a reader who is not in the channel has no buttons. */
const READ_ONLY = {
  id: '',
  kind: 'dm',
  isMember: false,
  canMentionChannel: false,
  withEcho: true,
} as const
const nothing = () => {}

function Row({
  recorded: { message, before },
  grouped = false,
  onReply,
}: {
  recorded: Recorded
  grouped?: boolean
  onReply?: (id: string) => void
}) {
  return (
    <>
      <MessageRow
        channel={READ_ONLY}
        message={message}
        grouped={grouped}
        canEdit={false}
        canDelete={false}
        editing={false}
        onEdit={nothing}
        onDelete={nothing}
        onReact={nothing}
        onAddReaction={nothing}
        onWho={nothing}
        onReply={onReply}
      />
      {!message.body && <Note>Files only, which are not kept for owners</Note>}
      {before.map((body, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: earlier texts only ever grow at the end
        <Note key={i}>
          Before it was changed: <MessageText plain body={body} mentions={message.mentions} />
        </Note>
      ))}
    </>
  )
}

const Note = ({ children }: { children: ReactNode }) => (
  <li className="whitespace-pre-wrap break-words px-3 pl-12 text-muted text-xs">{children}</li>
)

/** From the bottom up, as a conversation opens: at the newest, and staying put when older ones load. */
const Scroller = ({ children }: { children: ReactNode }) => (
  <div className="flex min-h-0 flex-1 flex-col-reverse overflow-y-auto py-2">
    <div className="mb-auto w-full">{children}</div>
  </div>
)

const Footer = ({ name }: { name: string }) => (
  <p className="shrink-0 border-[color:var(--border-subtle)] border-t px-4 py-3 text-muted text-sm">
    You are reading {name}’s Ask Echo as an owner. Only they can write here.
  </p>
)

function Threads({ threads, onOpen }: { threads: RecordedThread[]; onOpen: (id: string) => void }) {
  let previous: { authorId: string | undefined; at: Date } | undefined
  return (
    <ol aria-label="Messages">
      {threads.map(({ id, root, replies, startedAt }) => {
        const newDay = !(previous && sameDay(previous.at, startedAt))
        const authorId = root?.message.author?.id
        const grouped = follows(previous, authorId, startedAt)
        previous = { authorId, at: startedAt }
        return (
          <Fragment key={id}>
            {newDay && <DayLine at={startedAt} />}
            {root ? (
              <Row recorded={root} grouped={grouped} onReply={onOpen} />
            ) : (
              <li className="px-3 py-2 pl-12 text-sm">
                <p className="text-muted italic">Asked before owners could read it</p>
                <button
                  type="button"
                  className="text-link pointer-coarse:min-h-11"
                  onClick={() => onOpen(id)}
                >
                  {replies.length === 1 ? '1 later reply' : `${replies.length} later replies`}
                </button>
              </li>
            )}
          </Fragment>
        )
      })}
    </ol>
  )
}

function Thread({ thread: { root, replies } }: { thread: RecordedThread }) {
  let previous: { authorId: string | undefined; at: Date } | undefined
  return (
    <Scroller>
      <ol aria-label="Original message">
        {root ? <Row recorded={root} /> : <Note>Asked before owners could read it</Note>}
      </ol>
      <p className="divider my-1 px-3 text-muted text-xs">
        {replies.length} {replies.length === 1 ? 'reply' : 'replies'}
      </p>
      <ol aria-label="Replies">
        {replies.map(one => {
          const { author, createdAt } = one.message
          const grouped = follows(previous, author?.id, createdAt)
          previous = { authorId: author?.id, at: createdAt }
          return <Row key={one.message.id} recorded={one} grouped={grouped} />
        })}
      </ol>
    </Scroller>
  )
}

function Conversation({ userId }: { userId: string }) {
  const record = useRecord(userId)
  const { data } = record
  const person: Person | null | undefined = data?.pages[0]?.person
  const threads = useMemo(() => {
    if (!data || !person) return []
    // A thread started meanwhile moves the rest along a page, so one can come twice.
    const found = new Map(data.pages.flatMap(page => page.items).map(one => [one.id, one]))
    return [...found.values()].reverse().map(one => asThread(one, person))
  }, [data, person])
  const [params, setParams] = useSearchParams()
  const open = threads.find(one => one.id === params.get('thread'))
  const show = useCallback((id: string) => setParams({ thread: id }), [setParams])
  const close = useCallback(() => setParams({}), [setParams])
  if (person === null) return <NotThere />
  const name = person ? (person.name ?? person.email) : ''
  return (
    <div className="@container flex min-h-0 flex-1">
      <div
        className={`min-h-0 min-w-0 flex-1 flex-col ${open ? 'hidden @min-[700px]:flex' : 'flex'}`}
      >
        <ColumnHeader>
          <Link
            to={SETTINGS}
            className="btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            aria-label="Back to settings"
            title="Back to settings"
          >
            <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
          </Link>
          <EchoAvatar />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold">{ECHO_NAME}</h1>
              <AssistantLabel />
            </div>
            {person && <p className="truncate text-muted text-xs">{name}’s Ask Echo, read only</p>}
          </div>
        </ColumnHeader>
        {record.isPending ? (
          <SkeletonRows rows={5} className="p-3" />
        ) : !person ? (
          <div role="alert" className="p-3 text-sm">
            <p>{record.error?.message}</p>
            <button type="button" className="btn btn-sm mt-2" onClick={() => record.refetch()}>
              Try again
            </button>
          </div>
        ) : (
          <>
            <Scroller>
              {record.hasNextPage && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
                    disabled={record.isFetchingNextPage}
                    onClick={() => record.fetchNextPage()}
                  >
                    {record.isFetchingNextPage ? 'Loading…' : 'Load older messages'}
                  </button>
                </div>
              )}
              {threads.length ? (
                <Threads threads={threads} onOpen={show} />
              ) : (
                <p className="p-3 text-muted text-sm">Nothing asked since owners could read it.</p>
              )}
            </Scroller>
            <Footer name={name} />
          </>
        )}
      </div>
      {open && (
        <SidePanel title="Thread" showing={open.id} takesFocus onClose={close}>
          <Thread key={open.id} thread={open} />
        </SidePanel>
      )}
    </div>
  )
}

export default function RecordPage() {
  const { userId = '' } = useParams()
  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col bg-[color:var(--surface-panel)]">
      <Conversation key={userId} userId={userId} />
    </div>
  )
}
