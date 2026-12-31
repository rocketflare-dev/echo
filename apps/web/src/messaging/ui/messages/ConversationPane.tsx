import { ChatBubbleLeftIcon } from '@heroicons/react/24/outline'
import {
  ApiError,
  ConfirmModal,
  EmptyState,
  SkeletonRows,
  useAuth,
} from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import type { About } from '@rocketflare/shared/ask-about/index'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Decision } from '@rocketflare/shared/decisions/index'
import { OWNERS_READ } from '@rocketflare/shared/echo-oversight/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { follows, groupOf, sameDay } from '@rocketflare/shared/messages/grouping'
import type { Message } from '@rocketflare/shared/messages/index'
import { stillUnsent } from '@rocketflare/shared/messages/outbox'
import { deleteWarning, rightsOver } from '@rocketflare/shared/messages/rights'
import { aboutOf, saysArrived } from '@rocketflare/shared/messages/words'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useChannelApps } from '../apps/useApps'
import { ClosedBox } from '../blocking/ClosedBox'
import { useBlockedIds } from '../blocking/useBlocks'
import { RecordDialog } from '../decisions/DecisionDialog'
import { useDecisionMarks, useRemoveDecision, useSuggestions } from '../decisions/useDecisions'
import { EchoStart } from '../echo/EchoStart'
import type { MessageBox } from '../editor/MessageInput'
import { FactsNotice } from '../facts/FactsNotice'
import { FILES_NOT_ALLOWED, shareFiles } from '../files/attachments'
import { useFileDrop } from '../files/useFileDrop'
import { usePasteAnywhere } from '../files/usePasteAnywhere'
import { standingOf } from '../guests/StandingBadge'
import { useIsGuest } from '../guests/useIsGuest'
import { OutsiderNotice } from '../mentions/OutsiderNotice'
import { EmojiPicker } from '../reactions/EmojiPicker'
import { ReactionPeople } from '../reactions/ReactionPeople'
import { useSetReaction } from '../reactions/useReactions'
import { ReportModal } from '../reports/ReportModal'
import { useLinkedMessage } from '../search/useLinkedMessage'
import { isTouch } from '../touch'
import { TypingLine } from '../typing/TypingLine'
import { Composer } from './components/Composer'
import { DayLine } from './components/DayLine'
import { EditComposer } from './components/EditComposer'
import { MessageRow, UnsentRow } from './components/MessageRow'
import { askAbout, useOutbox, useOutsiders } from './hooks/useLocalState'
import { useMarkRead } from './hooks/useMarkRead'
import { useMessageActions, useMessages } from './hooks/useMessages'
import { useScrollPlace } from './hooks/useScrollPlace'
import { messagesOf, openingAt, savedClientIds } from './window'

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
  /** Opens the channel's list of decisions, or one of them. */
  onShowDecisions?: (id?: string) => void
}

const asksEcho = (body: string) => splitMentions(body).some(part => part.kind === 'echo')

const EDGE = 200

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
  onShowDecisions,
}: ConversationPaneProps) {
  const rootId = openRoot ?? null
  const { user, tenant } = useAuth()
  const me = user?.id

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
  const blocked = useBlockedIds()
  // The one other person of a direct message.
  const only = channel.kind === 'dm' && channel.people.length === 1 ? channel.people[0] : undefined
  const iBlocked = only && blocked.ids.has(only.id) ? only : undefined
  const shut = Boolean(iBlocked) || Boolean(only && unsent.some(one => one.closed))

  const messages = useMemo(() => messagesOf(pages.data), [pages.data])

  // A guest reads a channel's decisions, and records none. A direct message has none.
  const guest = useIsGuest()
  const mayDecide = !guest && channel.isMember && channel.kind !== 'dm' && !channel.withEcho
  const isPublic = channel.kind === 'public' && !channel.community && !channel.withEcho
  // Echo notices decisions in public channels only, and in none that outsiders join.
  const suggestions = useSuggestions(channel.id, mayDecide && isPublic)
  // Whoever is offered the list sees which messages are in it.
  const marks = useDecisionMarks(
    channel.id,
    !guest && channel.kind !== 'dm' && !channel.withEcho && onShowDecisions !== undefined
  )
  const { mutate: dismiss } = useRemoveDecision(channel.id)
  const onNotADecision = useCallback((one: Decision) => dismiss(one.id), [dismiss])
  const [deciding, setDeciding] = useState<Message | null>(null)

  const saved = useMemo(() => savedClientIds(messages, me), [messages, me])
  const waiting = useMemo(() => stillUnsent(unsent, saved), [unsent, saved])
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
  // Until the blocks are known, no message is drawn.
  const isLoaded = pages.data !== undefined && !blocked.loading
  const lastSeq = rootId ? (root?.thread?.lastSeq ?? 0) : channel.lastSeq
  const [lastOnOpen, setLastOnOpen] = useState(rootId ? null : channel.lastSeq)
  if (lastOnOpen === null && isLoaded) setLastOnOpen(lastSeq)
  const markOpened = useCallback(() => {
    if (isLoaded && lastOnOpen !== null) markSeen(lastOnOpen)
  }, [isLoaded, markSeen, lastOnOpen])
  useEffect(markOpened, [markOpened])
  // A box that appears under a message moves the rows as a new message does: the reader's place is kept.
  const rows = useMemo(
    () => [messages, pending.length, suggestions, marks],
    [messages, pending.length, suggestions, marks]
  )
  const scroll = useScrollPlace({
    atBottom,
    loaded: isLoaded,
    newestLoaded,
    content: rows,
    onSeen: markSeen,
  })
  const { measure, toBottom, toTarget } = scroll

  const linked = useLinkedMessage({
    target,
    messages,
    loaded: isLoaded,
    loadAt,
    toTarget,
    blocked: blocked.ids,
  })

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

  const box = useRef<MessageBox>(null)
  const shown = useRef(true)
  useEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])
  // A question to Echo is answered in its thread, which opens beside it.
  // A guest cannot ask Echo: their "@echo" posts as any message does.
  const echoOn = useNavGuard()({ domain: ASK_ECHO_ID }) && !guest
  const onSend = useCallback(
    (
      body: string,
      mentions: { id: string; name: string | null }[],
      files: MessageFile[],
      about?: About
    ) => {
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
          : undefined,
        // Only a question to Echo is about anything.
        asksEcho(body) ? about : undefined
      )
    },
    [goToNewest, send, onReply, channel.withEcho, echoOn]
  )

  const client = useQueryClient()
  // Asked in the message's thread, which opens when this is the channel.
  const onAsk = useCallback(
    (message: Message) => {
      const threadId = message.rootId ?? message.id
      askAbout(client, channel.id, threadId, aboutOf(message))
      if (!rootId) onReply?.(threadId)
    },
    [client, channel.id, rootId, onReply]
  )
  const mayAsk = echoOn && channel.isMember && !channel.withEcho && Boolean(rootId || onReply)

  // Who may delete an app's message in a private channel is whoever may add apps there: asked of the server only
  // once such a message's buttons come up.
  const [askedOf, setAskedOf] = useState<string>()
  const appRights = useChannelApps(channel.id, askedOf === channel.id)
  const askAppRights = useCallback(() => setAskedOf(channel.id), [channel.id])
  const [editing, setEditing] = useState<Message | null>(null)
  const [deleting, setDeleting] = useState<Message | null>(null)
  const [adding, setAdding] = useState<string | null>(null)
  const [who, setWho] = useState<string | null>(null)
  const [reporting, setReporting] = useState<Message | null>(null)
  // A thread is opened to be answered, or on a touch screen to be read first.
  useEffect(() => {
    if (rootId && isLoaded && !isTouch()) box.current?.focus()
  }, [rootId, isLoaded])
  const stopEditing = useCallback(() => setEditing(null), [])
  // Back to the box that was put aside, and its draft.
  const wasEditing = useRef(false)
  const { toEditing } = scroll
  useEffect(() => {
    if (wasEditing.current && !editing) box.current?.focus()
    wasEditing.current = editing !== null
    if (editing) toEditing()
  }, [editing, toEditing])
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
    // A card is not words to change.
    const last = messages.filter(m => m.author?.id === me && !m.deletedAt && !m.card).at(-1)
    if (last) setEditing(last)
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

  const others = arrived.messages.filter(
    m => m.author?.id !== me && !blocked.ids.has(m.author?.id ?? '')
  )
  const announcement = blocked.loading ? '' : saysArrived(others)

  // The same object until one of these moves: a new message changes the channel's numbers, and must not
  // draw every row again.
  const { id, kind, isMember, canMentionChannel, withEcho, guestIds, community } = channel
  const rowChannel = useMemo(
    () => ({ id, kind, isMember, canMentionChannel, withEcho, guestIds, community }),
    [id, kind, isMember, canMentionChannel, withEcho, guestIds, community]
  )

  const myself = { id: me ?? '', name: user?.name ?? null, avatarUrl: user?.avatarUrl ?? null }
  let previous: { authorId: string | undefined; at: Date } | undefined

  const row = (message: Message, grouped: boolean, isRoot = false) => {
    const may = rightsOver(message, channel, { id: me, role: tenant?.role })
    const askApps = Boolean(message.app) && channel.kind === 'private' && !guest
    return (
      <MessageRow
        channel={rowChannel}
        message={message}
        grouped={grouped}
        blocked={blocked.ids.has(message.author?.id ?? '')}
        isRoot={isRoot}
        target={!isRoot && message.seq === linked.mark}
        canEdit={may.edit && !message.card}
        canDelete={may.delete || (askApps && appRights.data?.canAdd === true)}
        onTools={askApps ? askAppRights : undefined}
        editing={editing?.id === message.id}
        onEdit={setEditing}
        onDelete={setDeleting}
        onReply={rootId ? undefined : onReply}
        onReact={react}
        onAddReaction={setAdding}
        onAsk={
          mayAsk && !message.deletedAt && message.echo?.state !== 'thinking' ? onAsk : undefined
        }
        onReport={
          message.deletedAt ||
          message.echo?.state === 'thinking' ||
          (!message.echo && message.author?.id === me)
            ? undefined
            : setReporting
        }
        onWho={setWho}
        onDecide={
          mayDecide && !message.deletedAt && !message.echo && !message.app && !marks.has(message.id)
            ? setDeciding
            : undefined
        }
        mark={marks.get(message.id)}
        onShowDecision={onShowDecisions}
        suggestion={suggestions.get(message.id)}
        onNotADecision={onNotADecision}
      />
    )
  }
  // A deleted message with no replies takes none.
  const closed = root?.deletedAt != null && !root.thread?.replyCount

  const mayUpload = channel.mayUpload !== false
  const share = (files: File[]) =>
    shareFiles({ client, channelId: channel.id, rootId }, channel, files)
  const writes = channel.isMember && !closed && !shut
  const drop = useFileDrop(writes && !channel.withEcho, share)
  const pane = useRef<HTMLDivElement>(null)
  usePasteAnywhere(pane, { enabled: writes && !editing, first: !rootId }, files => {
    share(files)
    box.current?.focus()
  })

  return (
    <div ref={pane} className="relative flex h-full min-h-0 flex-1 flex-col" {...drop.handlers}>
      {drop.over && (
        <div className="pointer-events-none absolute inset-2 z-30 flex items-center justify-center rounded-lg border-2 border-primary border-dashed bg-base-100/90 p-4 text-center font-medium text-sm">
          {mayUpload
            ? `Drop files to share ${rootId ? 'in this thread' : `in ${to}`}`
            : FILES_NOT_ALLOWED}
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
          {pages.isPending || (pages.data && blocked.loading) ? (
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
                    !isNewFrom && follows(previous, groupOf(message), message.createdAt)
                  previous = { authorId: groupOf(message), at: message.createdAt }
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
                      <UnsentRow
                        unsent={one}
                        author={myself}
                        grouped={grouped}
                        standing={standingOf(channel, myself.id)}
                        onRetry={retry}
                      />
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
      {channel.isMember && !closed && !rootId && !channel.community && (
        <FactsNotice kind={channel.kind} />
      )}
      {channel.ownersRead && <p className="px-4 pb-1 text-muted text-xs">{OWNERS_READ}</p>}
      {channel.isMember && !closed && editing && (
        <EditComposer
          key={editing.id}
          channel={rowChannel}
          message={editing}
          saving={edit.isPending}
          inputRef={box}
          onCancel={stopEditing}
          onSave={onSave}
        />
      )}
      {channel.isMember && !closed && !editing && shut && <ClosedBox blocked={iBlocked} />}
      {channel.isMember && !closed && !editing && !shut && (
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
        <ReactionPeople
          channelId={channel.id}
          messageId={who}
          place={channel}
          onClose={() => setWho(null)}
        />
      )}
      {deciding && (
        <RecordDialog
          channelId={channel.id}
          message={deciding}
          guess={suggestions.get(deciding.id)?.replaces ?? null}
          lastDay={suggestions.get(deciding.id)?.lastDay ?? null}
          onClose={() => setDeciding(null)}
          onShowAll={onShowDecisions && (() => onShowDecisions())}
        />
      )}
      {reporting && (
        <ReportModal
          subject={{
            kind: 'message',
            channelId: channel.id,
            messageId: reporting.id,
            echo: reporting.echo !== null,
            // An app is nobody who could be told of the report.
            name: reporting.app ? null : (reporting.author?.name ?? null),
          }}
          onClose={() => setReporting(null)}
        />
      )}
      <ConfirmModal
        isOpen={deleting !== null}
        title="Delete this message?"
        message={deleteWarning(deleting ?? { files: [] })}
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
