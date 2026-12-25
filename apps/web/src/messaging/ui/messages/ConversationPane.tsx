import { ChatBubbleLeftIcon } from '@heroicons/react/24/outline'
import { ConfirmModal, EmptyState, SkeletonRows, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Composer } from './components/Composer'
import { authorName, MessageRow, UnsentRow } from './components/MessageRow'
import { useOutbox } from './hooks/useLocalState'
import { useMarkRead } from './hooks/useMarkRead'
import { useMessageActions, useMessages } from './hooks/useMessages'
import { useScrollPlace } from './hooks/useScrollPlace'
import { messagesOf } from './window'

/**
 * The conversation: the messages of one channel and the box to write in. The channel's page gives it
 * the channel and the space, and draws the header and the Join button; give it `key={channel.id}`.
 */
export interface ConversationPaneProps {
  channel: Channel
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

export function ConversationPane({ channel }: ConversationPaneProps) {
  const { user, tenant } = useAuth()
  const me = user?.id
  const moderates = channel.kind === 'public' && ['owner', 'admin'].includes(tenant?.role ?? '')

  /** Where the reader had got to when they opened the channel: the "New" line stays there. */
  const [readOnOpen] = useState(() => (channel.unread ? channel.lastReadSeq : null))
  const atBottom = useRef(true)
  const { pages, newestLoaded, changesFailed, arrived, loadOlder, loadNewer, loadNewest } =
    useMessages(channel.id, readOnOpen === null ? {} : { around: readOnOpen + 1 }, atBottom)
  const { unsent, send, retry, forget } = useOutbox(channel.id)
  const { edit, remove } = useMessageActions(channel.id, atBottom)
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

  const markSeen = useMarkRead(channel)
  // Opening a channel clears its unread mark, however long the backlog; the "New" line keeps the
  // reader's place. What arrives after that is read once it has been on screen.
  const [lastOnOpen] = useState(channel.lastSeq)
  const isLoaded = pages.data !== undefined
  const markOpened = useCallback(() => {
    if (isLoaded) markSeen(lastOnOpen)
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
  const { measure, toBottom } = scroll

  useEffect(() => {
    const seen = () => {
      markOpened()
      measure()
    }
    document.addEventListener('visibilitychange', seen)
    return () => document.removeEventListener('visibilitychange', seen)
  }, [markOpened, measure])

  /** The newest message there is, and the newest the reader has been at the bottom for. */
  const latest = Math.max(channel.lastSeq, arrived.seq, messages.at(-1)?.seq ?? 0)
  const [followedTo, setFollowedTo] = useState(channel.lastSeq)
  useEffect(() => {
    if (scroll.following) setFollowedTo(latest)
  }, [scroll.following, latest])
  const hasNewBelow = !scroll.following && latest > followedTo

  const goToNewest = useCallback(async () => {
    if (!newestLoaded) await loadNewest()
    toBottom()
  }, [newestLoaded, loadNewest, toBottom])

  const onSend = useCallback(
    (body: string) => {
      void goToNewest()
      send(body)
    },
    [goToNewest, send]
  )

  const box = useRef<HTMLTextAreaElement>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deleting, setDeleting] = useState<Message | null>(null)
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
        ? `${authorName(others[0].author)}: ${others[0].body.slice(0, 200)}`
        : ''

  const myself = { id: me ?? '', name: user?.name ?? null, avatarUrl: user?.avatarUrl ?? null }
  let previous: { authorId: string | undefined; at: Date } | undefined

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
              <p>The messages did not load.</p>
              <button type="button" className="btn btn-sm mt-2" onClick={() => pages.refetch()}>
                Try again
              </button>
            </div>
          ) : (
            <>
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
              {messages.length === 0 && pending.length === 0 && (
                <EmptyState
                  icon={ChatBubbleLeftIcon}
                  message="No messages yet"
                  description={
                    channel.isMember ? 'Write the first one below.' : 'Join to write the first one.'
                  }
                />
              )}
              <ol aria-label="Messages">
                {messages.map(message => {
                  const isNewFrom = message.id === newFrom
                  const grouped =
                    !isNewFrom && follows(previous, message.author?.id, message.createdAt)
                  previous = { authorId: message.author?.id, at: message.createdAt }
                  const mine = message.author?.id === me && channel.isMember
                  return (
                    <Fragment key={message.id}>
                      {isNewFrom && (
                        <li data-new-line className="divider divider-primary my-1 px-3 text-xs">
                          New
                        </li>
                      )}
                      <MessageRow
                        message={message}
                        grouped={grouped}
                        canEdit={mine}
                        canDelete={mine || moderates}
                        editing={editingId === message.id}
                        saving={editingId === message.id && edit.isPending}
                        onEdit={setEditingId}
                        onCancelEdit={stopEditing}
                        onSave={onSave}
                        onDelete={setDeleting}
                      />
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
      {channel.isMember && (
        <Composer
          channelId={channel.id}
          label={`Message ${to}`}
          inputRef={box}
          onSend={onSend}
          onEditLast={editLast}
        />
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
