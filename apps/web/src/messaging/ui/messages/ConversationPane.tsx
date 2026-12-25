import { ChatBubbleLeftIcon } from '@heroicons/react/24/outline'
import { ConfirmModal, EmptyState, SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { plainText } from '../mentions/draft'
import { OutsiderNotice } from '../mentions/OutsiderNotice'
import { EmojiPicker } from '../reactions/EmojiPicker'
import { ReactionPeople } from '../reactions/ReactionPeople'
import { useSetReaction } from '../reactions/useReactions'
import { Composer } from './components/Composer'
import { authorName, MessageRow, UnsentRow } from './components/MessageRow'
import { useOutbox, useOutsiders } from './hooks/useLocalState'
import { useMarkRead } from './hooks/useMarkRead'
import { useMessageActions, useMessages } from './hooks/useMessages'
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
}

const GROUP_MS = 5 * 60 * 1000
const EDGE = 200

/** One person's messages within five minutes share a name and time. */
const follows = (
  previous: { authorId: string | undefined; at: Date } | undefined,
  authorId: string | undefined,
  at: Date
) =>
  authorId !== undefined &&
  previous?.authorId === authorId &&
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
    target !== undefined
      ? { around: target }
      : readOnOpen === null
        ? {}
        : { around: readOnOpen + 1 },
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

  // A link to another message of the conversation that is already open.
  const goneTo = useRef(target)
  useEffect(() => {
    if (!isLoaded || target === goneTo.current) return
    goneTo.current = target
    if (target === undefined) return
    if (messages.some(m => m.seq === target)) requestAnimationFrame(toTarget)
    else void loadAt({ around: target }).then(() => requestAnimationFrame(toTarget))
  }, [isLoaded, target, messages, loadAt, toTarget])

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

  const onSend = useCallback(
    (body: string, mentions: { id: string; name: string | null }[]) => {
      void goToNewest()
      send(body, mentions)
    },
    [goToNewest, send]
  )

  const box = useRef<HTMLTextAreaElement>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Message | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [who, setWho] = useState<string | null>(null)
  // A thread is opened to be answered.
  useEffect(() => {
    if (rootId && isLoaded) box.current?.focus()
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

  const to =
    channel.kind === 'dm'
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
      : others[0]
        ? `${authorName(others[0].author)}: ${plainText(others[0].body, others[0].mentions).slice(0, 200)}`
        : ''

  const myself = { id: me ?? '', name: user?.name ?? null, avatarUrl: user?.avatarUrl ?? null }
  let previous: { authorId: string | undefined; at: Date } | undefined

  const row = (message: Message, grouped: boolean, isRoot = false) => {
    const mine = message.author?.id === me && channel.isMember
    return (
      <MessageRow
        channel={channel}
        message={message}
        grouped={grouped}
        isRoot={isRoot}
        target={!isRoot && message.seq === target}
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

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col">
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
              {!rootId && messages.length === 0 && pending.length === 0 && (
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
                  const grouped =
                    !isNewFrom && follows(previous, message.author?.id, message.createdAt)
                  previous = { authorId: message.author?.id, at: message.createdAt }
                  return (
                    <Fragment key={message.id}>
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
                  const grouped = follows(previous, me, one.createdAt)
                  previous = { authorId: me, at: one.createdAt }
                  return (
                    <UnsentRow
                      key={one.clientId}
                      unsent={one}
                      author={myself}
                      grouped={grouped}
                      onRetry={retry}
                    />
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
      {(!online || changesFailed) && (
        <p role="status" className="text-muted px-3 py-1 text-xs">
          Connection lost. Messages will catch up when it returns.
        </p>
      )}
      <OutsiderNotice channel={channel} people={outsiders.people} onDone={outsiders.clear} />
      {channel.isMember && !closed && (
        <Composer
          channel={channel}
          rootId={rootId}
          label={rootId ? 'Reply in thread' : `Message ${to}`}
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
        message="Its text is removed for everyone. This cannot be undone."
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
