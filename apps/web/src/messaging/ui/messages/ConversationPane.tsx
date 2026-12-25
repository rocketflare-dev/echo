import { ChatBubbleLeftIcon } from '@heroicons/react/24/outline'
import {
  ApiError,
  ConfirmModal,
  EmptyState,
  formatDate,
  SkeletonRows,
  useAuth,
} from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { echoSays } from '../echo/EchoBody'
import { EchoStart } from '../echo/EchoStart'
import { addFiles } from '../files/attachments'
import { useFileDrop } from '../files/useFileDrop'
import { plainText } from '../mentions/draft'
import { OutsiderNotice } from '../mentions/OutsiderNotice'
import { EmojiPicker } from '../reactions/EmojiPicker'
import { ReactionPeople } from '../reactions/ReactionPeople'
import { useSetReaction } from '../reactions/useReactions'
import { useLinkedMessage } from '../search/useLinkedMessage'
import { TypingLine } from '../typing/TypingLine'
import { Composer } from './components/Composer'
import { authorName, MessageRow, UnsentRow } from './components/MessageRow'
import { useOutbox, useOutsiders } from './hooks/useLocalState'
import { useMarkRead } from './hooks/useMarkRead'
import { openingAt, useMessageActions, useMessages } from './hooks/useMessages'
import { useScrollPlace } from './hooks/useScrollPlace'
import { messagesOf } from './window'

/**
 * The conversation: the messages of one channel, or of one thread in it, and the box to write in.
 * The channel's page gives it the channel and the space, and draws the header and the Join button;
 * give it `key={channel.id}`, and a thread `key={rootId}`.
 */
export interface ConversationPaneProps {
  channel: Channel
  /** The original, to show its thread instead of the channel. */
  rootId?: string
  /** The `seq` of a linked message: opened there, and marked. */
  target?: number
  /** Opens a message's thread; absent inside one. */
  onReply?: (messageId: string) => void
  /** A thread whose original is no longer there. */
  onGone?: () => void
  /** Told whether anything has been said here. */
  onContent?: (some: boolean) => void
}

const asksEcho = (body: string) => splitMentions(body).some(part => part.kind === 'echo')

/** Writing brings up a keyboard over the messages, so there only a tap puts the cursor in the box. */
const isTouch = () => window.matchMedia?.('(pointer: coarse)').matches === true

const GROUP_MS = 5 * 60 * 1000
const EDGE = 200

const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()

/** Names the day the messages under it were written. */
function DayLine({ at }: { at: Date }) {
  return (
    <li data-day-line className="divider my-1 px-3 font-medium text-muted text-xs">
      {formatDate(at)}
    </li>
  )
}

/** One person's messages within five minutes share a name and time. */
const follows = (
  previous: { authorId: string | undefined; at: Date } | undefined,
  authorId: string | undefined,
  at: Date
) =>
  authorId !== undefined &&
  previous?.authorId === authorId &&
  sameDay(previous.at, at) &&
  at.getTime() - previous.at.getTime() < GROUP_MS

function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}

export function ConversationPane({
  channel,
  rootId: openRoot,
  target,
  onReply,
  onContent,
  onGone,
}: ConversationPaneProps) {
  const rootId = openRoot ?? null
  const { user, tenant } = useAuth()
  const me = user?.id
  const moderates = channel.kind === 'public' && ['owner', 'admin'].includes(tenant?.role ?? '')

  /** Where the reader had got to when they opened the channel: the "New" line stays there. */
  const [readOnOpen] = useState(() => (!rootId && channel.unread ? channel.lastReadSeq : null))
  const atBottom = useRef(true)
  const {
    pages,
    root,
    newestLoaded,
    changesFailed,
    arrived,
    loadOlder,
    loadNewer,
    loadNewest,
    loadAt,
  } = useMessages(
    channel.id,
    rootId,
    openingAt({ unread: readOnOpen !== null, lastReadSeq: readOnOpen ?? 0 }, target),
    atBottom
  )
  const { unsent, send, retry, forget } = useOutbox(channel.id, rootId)
  const outsiders = useOutsiders(channel.id, rootId)
  const { edit, remove } = useMessageActions(channel.id, atBottom)
  const react = useSetReaction(channel.id, user?.name ?? 'You')
  const online = useOnline()

  const messages = useMemo(() => messagesOf(pages.data), [pages.data])

  // A message can arrive by the nudge before, or instead of, the answer to sending it.
  const saved = useMemo(
    () => new Set(messages.filter(m => m.author?.id === me).map(m => m.clientId)),
    [messages, me]
  )
  const waiting = useMemo(() => unsent.filter(one => !saved.has(one.clientId)), [unsent, saved])
  useEffect(() => {
    if (waiting.length < unsent.length) forget(saved)
  }, [waiting, unsent, saved, forget])
  const pending = newestLoaded ? waiting : []
  const some = messages.length > 0 || pending.length > 0 || pages.hasPreviousPage
  useEffect(() => onContent?.(some), [onContent, some])
  const gone = pages.error instanceof ApiError && pages.error.status === 404
  useEffect(() => {
    if (gone) onGone?.()
  }, [gone, onGone])

  const markSeen = useMarkRead(channel, rootId)
  // Opening a channel clears its unread mark, however long the backlog; the "New" line keeps the
  // reader's place. What arrives after that is read once it has been on screen.
  const isLoaded = pages.data !== undefined
  const lastSeq = rootId ? (root?.thread?.lastSeq ?? 0) : channel.lastSeq
  const [lastOnOpen, setLastOnOpen] = useState(rootId ? null : channel.lastSeq)
  if (lastOnOpen === null && isLoaded) setLastOnOpen(lastSeq)
  const markOpened = useCallback(() => {
    if (isLoaded && lastOnOpen !== null) markSeen(lastOnOpen)
  }, [isLoaded, markSeen, lastOnOpen])
  useEffect(markOpened, [markOpened])
  const rows = useMemo(() => [messages, pending.length], [messages, pending.length])
  const scroll = useScrollPlace({
    atBottom,
    loaded: pages.data !== undefined,
    newestLoaded,
    content: rows,
    onSeen: markSeen,
  })
  const { measure, toBottom, toTarget } = scroll

  const linked = useLinkedMessage({ target, messages, loaded: isLoaded, loadAt, toTarget })

  useEffect(() => {
    const seen = () => {
      markOpened()
      measure()
    }
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('focus', seen)
    return () => {
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('focus', seen)
    }
  }, [markOpened, measure])

  /** The newest message there is, and the newest the reader has been at the bottom for. */
  const latest = Math.max(lastSeq, arrived.seq, messages.at(-1)?.seq ?? 0)
  const [followedTo, setFollowedTo] = useState(lastSeq)
  useEffect(() => {
    if (scroll.following) setFollowedTo(latest)
  }, [scroll.following, latest])
  const hasNewBelow = !scroll.following && latest > followedTo

  const goToNewest = useCallback(async () => {
    if (!newestLoaded) await loadNewest()
    toBottom()
  }, [newestLoaded, loadNewest, toBottom])

  const box = useRef<HTMLTextAreaElement>(null)
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  // A question to Echo is answered in its thread, which opens beside it.
  const echoOn = useNavGuard()({ domain: ASK_ECHO_ID })
  const onSend = useCallback(
    (body: string, mentions: { id: string; name: string | null }[], files: MessageFile[]) => {
      void goToNewest()
      send(
        body,
        mentions,
        files,
        onReply && (channel.withEcho || (echoOn && asksEcho(body)))
          ? saved => {
              if (!shown.current) return
              if (isTouch()) box.current?.blur()
              onReply(saved.id)
            }
          : undefined
      )
    },
    [goToNewest, send, onReply, channel.withEcho, echoOn]
  )

  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Message | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [who, setWho] = useState<string | null>(null)
  // A thread is opened to be answered, or on a touch screen to be read first.
  useEffect(() => {
    if (rootId && isLoaded && !isTouch()) box.current?.focus()
  }, [rootId, isLoaded])
  const stopEditing = useCallback(() => {
    setEditingId(null)
    box.current?.focus()
  }, [])
  const { mutate: saveEdit } = edit
  const onSave = useCallback(
    (id: string, body: string) =>
      saveEdit(
        { id, body },
        {
          onSuccess: stopEditing,
          // A deleted message has nothing left to edit; other failures keep the text to try again.
          onError: error => {
            if ((error as { code?: string }).code === 'message_deleted') stopEditing()
          },
        }
      ),
    [saveEdit, stopEditing]
  )
  const editLast = () => {
    const last = messages.filter(m => m.author?.id === me && !m.deletedAt).at(-1)
    if (last) setEditingId(last.id)
  }

  const to = channel.withEcho
    ? 'Echo'
    : channel.kind === 'dm'
      ? channel.people.map(p => p.name ?? p.email).join(', ')
      : `#${channel.name}`
  const newFrom =
    readOnOpen === null
      ? undefined
      : messages.find(m => m.seq > readOnOpen && m.author?.id !== me)?.id

  const others = arrived.messages.filter(m => m.author?.id !== me)
  const announcement =
    others.length > 1
      ? `${others.length} new messages`
      : others[0]?.echo
        ? // At work, its line already starts with its name.
          others[0].echo.state === 'thinking'
          ? echoSays(others[0])
          : `${authorName(others[0])}: ${echoSays(others[0]).slice(0, 200)}`
        : others[0]
          ? `${authorName(others[0])}: ${
              plainText(others[0].body, others[0].mentions).slice(0, 200) ||
              `shared ${others[0].files.map(file => file.name).join(', ')}`
            }`
          : ''

  // The same object until one of these moves: a new message changes the channel's numbers, and must not
  // draw every row again.
  const { id, kind, isMember, canMentionChannel, withEcho } = channel
  const rowChannel = useMemo(
    () => ({ id, kind, isMember, canMentionChannel, withEcho }),
    [id, kind, isMember, canMentionChannel, withEcho]
  )

  const myself = { id: me ?? '', name: user?.name ?? null, avatarUrl: user?.avatarUrl ?? null }
  let previous: { authorId: string | undefined; at: Date } | undefined

  const row = (message: Message, grouped: boolean, isRoot = false) => {
    const mine = message.author?.id === me && channel.isMember
    return (
      <MessageRow
        channel={rowChannel}
        message={message}
        grouped={grouped}
        isRoot={isRoot}
        target={!isRoot && message.seq === linked.mark}
        canEdit={mine}
        canDelete={mine || moderates}
        editing={editingId === message.id}
        saving={editingId === message.id && edit.isPending}
        onEdit={setEditingId}
        onCancelEdit={stopEditing}
        onSave={onSave}
        onDelete={setDeleting}
        onReply={rootId ? undefined : onReply}
        onReact={react}
        onAddReaction={setAdding}
        onWho={setWho}
      />
    )
  }
  // A deleted message with no replies takes none.
  const closed = root?.deletedAt != null && !root.thread?.replyCount

  const client = useQueryClient()
  const drop = useFileDrop(channel.isMember && !closed && !channel.withEcho, files =>
    addFiles({ client, channelId: channel.id, rootId }, files)
  )

  return (
    <div className="relative flex h-full min-h-0 flex-1 flex-col" {...drop.handlers}>
      {drop.over && (
        <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-lg border-2 border-primary border-dashed bg-base-100/90 p-4 text-center font-medium text-sm">
          Drop files to share {rootId ? 'in this thread' : `in ${to}`}
        </div>
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroll.ref}
          data-testid="message-scroll"
          className="relative min-h-0 flex-1 overflow-y-auto py-2 [overflow-anchor:none]"
          onScroll={e => {
            const el = e.currentTarget
            measure()
            if (el.scrollTop < EDGE && pages.hasPreviousPage && !pages.isFetching) void loadOlder()
            else if (
              el.scrollHeight - el.scrollTop - el.clientHeight < EDGE &&
              pages.hasNextPage &&
              !pages.isFetching
            )
              void loadNewer()
          }}
        >
          {pages.isPending ? (
            <SkeletonRows rows={5} className="p-3" />
          ) : !pages.data ? (
            <div role="alert" className="p-3 text-sm">
              <p>{rootId ? 'The thread did not load.' : 'The messages did not load.'}</p>
              <button type="button" className="btn btn-sm mt-2" onClick={() => pages.refetch()}>
                Try again
              </button>
            </div>
          ) : (
            <>
              {root && (
                <>
                  <ol aria-label="Original message">{row(root, false, true)}</ol>
                  <p className="divider my-1 px-3 text-muted text-xs">
                    {root.thread?.replyCount ?? 0}{' '}
                    {root.thread?.replyCount === 1 ? 'reply' : 'replies'}
                  </p>
                </>
              )}
              {pages.hasPreviousPage && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
                    disabled={pages.isFetchingPreviousPage}
                    onClick={() => void loadOlder()}
                  >
                    {pages.isFetchingPreviousPage ? 'Loading…' : 'Load older messages'}
                  </button>
                </div>
              )}
              {!rootId && !some && channel.withEcho && (
                <EchoStart onAsk={question => onSend(question, [], [])} />
              )}
              {!rootId && !channel.withEcho && messages.length === 0 && pending.length === 0 && (
                <EmptyState
                  icon={ChatBubbleLeftIcon}
                  message="No messages yet"
                  description={
                    channel.isMember ? 'Write the first one below.' : 'Join to write the first one.'
                  }
                />
              )}
              <ol aria-label={rootId ? 'Replies' : 'Messages'}>
                {messages.map(message => {
                  const isNewFrom = message.id === newFrom
                  const newDay = !rootId && !(previous && sameDay(previous.at, message.createdAt))
                  const grouped =
                    !isNewFrom && follows(previous, message.author?.id, message.createdAt)
                  previous = { authorId: message.author?.id, at: message.createdAt }
                  return (
                    <Fragment key={message.id}>
                      {newDay && <DayLine at={message.createdAt} />}
                      {isNewFrom && (
                        <li data-new-line className="divider divider-primary my-1 px-3 text-xs">
                          New
                        </li>
                      )}
                      {row(message, grouped)}
                    </Fragment>
                  )
                })}
                {pending.map(one => {
                  const newDay = !rootId && !(previous && sameDay(previous.at, one.createdAt))
                  const grouped = follows(previous, me, one.createdAt)
                  previous = { authorId: me, at: one.createdAt }
                  return (
                    <Fragment key={one.clientId}>
                      {newDay && <DayLine at={one.createdAt} />}
                      <UnsentRow unsent={one} author={myself} grouped={grouped} onRetry={retry} />
                    </Fragment>
                  )
                })}
              </ol>
              {pages.hasNextPage && (
                <div className="flex justify-center">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
                    disabled={pages.isFetchingNextPage}
                    onClick={() => void loadNewer()}
                  >
                    {pages.isFetchingNextPage ? 'Loading…' : 'Load newer messages'}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
        {hasNewBelow && (
          <button
            type="button"
            className="btn btn-primary btn-sm absolute bottom-2 left-1/2 -translate-x-1/2 pointer-coarse:min-h-11"
            onClick={() => void goToNewest()}
          >
            New messages
          </button>
        )}
      </div>
      <div aria-live="polite" data-testid="announcer" className="sr-only">
        {announcement}
      </div>
      <div aria-live="polite" data-testid="linked-announcer" className="sr-only">
        {linked.announcement && <span key={linked.visit}>{linked.announcement}</span>}
      </div>
      {(!online || changesFailed) && (
        <p role="status" className="text-muted px-3 py-1 text-xs">
          Connection lost. Messages will catch up when it returns.
        </p>
      )}
      <OutsiderNotice channel={channel} people={outsiders.people} onDone={outsiders.clear} />
      {channel.isMember && !closed && !channel.withEcho && (
        <TypingLine channelId={channel.id} rootId={rootId} messages={messages} />
      )}
      {channel.isMember && !closed && (
        <Composer
          channel={channel}
          rootId={rootId}
          label={
            channel.withEcho
              ? rootId
                ? 'Ask a follow-up'
                : 'Ask Echo a question'
              : rootId
                ? 'Reply in thread'
                : `Message ${to}`
          }
          inputRef={box}
          onSend={onSend}
          onEditLast={editLast}
        />
      )}
      {adding && (
        <EmojiPicker
          onClose={() => setAdding(null)}
          onPick={emoji => {
            void react(adding, emoji, true)
            setAdding(null)
          }}
        />
      )}
      {who && (
        <ReactionPeople channelId={channel.id} messageId={who} onClose={() => setWho(null)} />
      )}
      <ConfirmModal
        isOpen={deleting !== null}
        title="Delete this message?"
        message={
          deleting?.files.length
            ? 'Its text and files are removed for everyone, and links to the files stop working. This cannot be undone.'
            : 'Its text is removed for everyone. This cannot be undone.'
        }
        confirmText="Delete"
        confirmButtonClass="btn-error"
        isLoading={remove.isPending}
        onCancel={() => setDeleting(null)}
        onConfirm={() => {
          if (deleting) remove.mutate(deleting.id, { onSettled: () => setDeleting(null) })
        }}
      />
    </div>
  )
}
