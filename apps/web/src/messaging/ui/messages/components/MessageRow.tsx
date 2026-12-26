import {
  ChatBubbleLeftRightIcon,
  ChevronRightIcon,
  ExclamationCircleIcon,
  FaceSmileIcon,
  PencilIcon,
  TrashIcon,
} from '@heroicons/react/24/outline'
import { formatDateTime, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import { MESSAGE_BODY_MAX, type Message } from '@rocketflare/shared/messages/index'
import { authorName } from '@rocketflare/shared/messages/words'
import { memo, useEffect, useRef, useState } from 'react'
import { RobotOutlineIcon } from '@/ask-echo/ui/public'
import { AboutLink, aboutWords } from '../../echo/AboutLine'
import { EchoBody } from '../../echo/EchoBody'
import { AssistantLabel, EchoAvatar } from '../../echo/EchoIdentity'
import type { Draft } from '../../editor/body'
import { type MessageBox, MessageInput } from '../../editor/MessageInput'
import type { MentionChannel } from '../../editor/useSuggestions'
import { MessageFiles } from '../../files/MessageFiles'
import { MessageText } from '../../mentions/MessageText'
import { PersonAvatar } from '../../people/PersonAvatar'
import { PERSON_NAME, PersonButton } from '../../people/PersonButton'
import { ReactionChips } from '../../reactions/ReactionChips'
import type { Unsent } from '../hooks/useLocalState'

export interface Author {
  id: string
  name: string | null
  avatarUrl: string | null
}

/** The name and time a run of one person's messages shares; a grouped row only indents. */
function Frame({
  author,
  echo = null,
  at,
  grouped,
}: {
  author: Author | null
  echo?: object | null
  at: Date
  grouped: boolean
}) {
  if (grouped) return null
  const name = authorName({ author, echo })
  return (
    <div className="relative flex items-baseline gap-2 pt-2 pl-9">
      {/* Picture and name are one button, so one stop for the keyboard. Echo has no profile. */}
      <PersonButton userId={echo ? null : author?.id} className="text-sm font-semibold">
        {/* Hung beside the text, its top level with the top of the name's capitals. */}
        <span className="absolute top-3 left-0 flex">
          {echo ? (
            <EchoAvatar />
          ) : (
            <PersonAvatar
              person={{ id: author?.id ?? 'gone', name, avatarUrl: author?.avatarUrl }}
              size="sm"
            />
          )}
        </span>
        <span className={PERSON_NAME}>{name}</span>
      </PersonButton>
      {echo && <AssistantLabel />}
      <time className="text-muted text-xs tabular-nums" dateTime={at.toISOString()}>
        {formatDateTime(at)}
      </time>
    </div>
  )
}

const BODY = 'message-text whitespace-pre-wrap break-words pl-9 text-sm'

/** What a row uses of its channel. None of it moves when a message arrives, so the other rows stay as they are. */
export type RowChannel = Pick<Channel, 'isMember'> & MentionChannel

interface MessageRowProps {
  channel: RowChannel
  message: Message
  grouped: boolean
  /** The message a link points at. */
  target?: boolean
  /** A thread's original: its place counts in the channel, not in the thread's list. */
  isRoot?: boolean
  canEdit: boolean
  canDelete: boolean
  editing: boolean
  saving: boolean
  onEdit: (id: string) => void
  onCancelEdit: () => void
  onSave: (id: string, body: string) => void
  onDelete: (message: Message) => void
  /** Absent inside a thread, where there is nothing further to open. */
  onReply?: (id: string) => void
  onReact: (id: string, emoji: string, on: boolean) => void
  onAddReaction: (id: string) => void
  /** Absent where this message cannot be asked about. */
  onAsk?: (message: Message) => void
  onWho: (id: string) => void
}

function Editor({
  channel,
  message,
  saving,
  onCancel,
  onSave,
}: {
  channel: RowChannel
  message: Message
  saving: boolean
  onCancel: () => void
  onSave: (id: string, body: string) => void
}) {
  const [draft, setDraft] = useState<Draft>({
    body: message.body,
    names: message.mentions,
    blank: false,
  })
  const [changed, setChanged] = useState(false)
  const box = useRef<MessageBox>(null)
  useEffect(() => box.current?.focus(), [])
  const tooLong = draft.body.length > MESSAGE_BODY_MAX
  const save = () => {
    if (draft.blank || saving || tooLong) return
    if (!changed || draft.body === message.body) onCancel()
    else onSave(message.id, draft.body)
  }
  return (
    <div className="pl-9">
      <MessageInput
        channel={channel}
        draft={draft}
        onDraft={next => {
          setDraft(next)
          setChanged(true)
        }}
        boxRef={box}
        below
        label="Edit your message"
        className="message-text textarea block h-auto min-h-8 w-full max-h-60 py-1.5 text-sm overflow-y-auto"
        onKey={e => {
          if (e.key !== 'Escape') return false
          e.stopPropagation()
          onCancel()
          return true
        }}
        onEnter={save}
      />
      {tooLong && (
        <p role="alert" className="pt-1 text-error text-xs">
          This message is too long. Shorten it to save.
        </p>
      )}
      <div className="mt-1 flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-xs pointer-coarse:min-h-11"
          title="Save (Enter)"
          disabled={saving || draft.blank || tooLong}
          onClick={save}
        >
          Save
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-xs pointer-coarse:min-h-11"
          title="Cancel (Esc)"
          onClick={onCancel}
        >
          Cancel
        </button>
      </div>
    </div>
  )
}

const TOOL = 'btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** "3 replies" under an original, marked when the reader has some to read. */
function Replies({
  thread,
  onOpen,
}: {
  thread: NonNullable<Message['thread']>
  onOpen: () => void
}) {
  // Echo has no account, so it is not among the repliers: it takes its place in the order.
  const faces = thread.repliers.map(({ id, name, avatarUrl }) => (
    <PersonAvatar key={id} person={{ id, name: name ?? '?', avatarUrl }} size="sm" />
  ))
  if (thread.echoAt !== undefined) faces.splice(thread.echoAt, 0, <EchoAvatar key="echo" />)
  return (
    <div className="py-1 pl-9">
      <button
        type="button"
        className="thread-row flex w-full max-w-xl items-center gap-2 rounded-lg border p-1 pr-2 text-left text-sm pointer-coarse:min-h-11"
        onClick={onOpen}
      >
        <span aria-hidden="true" className="flex shrink-0 items-center gap-1">
          {faces.slice(0, 3)}
        </span>
        <span
          className={`text-link whitespace-nowrap ${thread.unread ? 'font-bold' : 'font-medium'}`}
        >
          {thread.replyCount} {thread.replyCount === 1 ? 'reply' : 'replies'}
        </span>
        <span
          className="min-w-0 truncate text-muted tabular-nums"
          title={formatDateTime(thread.lastReplyAt)}
        >
          Last reply {timeAgo(thread.lastReplyAt)}
        </span>
        {/* A dot and a word: never colour alone. */}
        {thread.unread && (
          <span className="flex items-center gap-1">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />
            New
          </span>
        )}
        <ChevronRightIcon aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted" />
      </button>
    </div>
  )
}

export const MessageRow = memo(function MessageRow({
  channel,
  message,
  grouped,
  target = false,
  isRoot = false,
  canEdit,
  canDelete,
  editing,
  saving,
  onEdit,
  onCancelEdit,
  onSave,
  onDelete,
  onReply,
  onReact,
  onAddReaction,
  onAsk,
  onWho,
}: MessageRowProps) {
  const deleted = message.deletedAt !== null
  const canReact = channel.isMember
  const canReply = onReply !== undefined && channel.isMember
  return (
    <li
      data-row={message.id}
      data-seq={isRoot ? undefined : message.seq}
      data-target={target ? '' : undefined}
      aria-current={target ? 'location' : undefined}
      // A finger has no hover: a tap focuses the message, which shows its buttons over it.
      tabIndex={-1}
      className={`group relative px-3 py-0.5 outline-none pointer-coarse:focus-within:bg-[color:var(--message-active)] motion-safe:transition-colors motion-safe:duration-700 ${target ? 'bg-[color:var(--message-target)]' : ''}`}
      title={grouped ? formatDateTime(message.createdAt) : undefined}
    >
      <Frame author={message.author} echo={message.echo} at={message.createdAt} grouped={grouped} />
      {!deleted && message.about && (
        <AboutLink about={message.about} channelId={message.channelId} threadId={message.rootId} />
      )}
      {deleted ? (
        <p className="text-muted pl-9 text-sm italic">Message deleted</p>
      ) : message.echo ? (
        <EchoBody message={message} channel={channel} />
      ) : editing ? (
        <Editor
          channel={channel}
          message={message}
          saving={saving}
          onCancel={onCancelEdit}
          onSave={onSave}
        />
      ) : (
        // A message of files alone has no line of text.
        (message.body || message.editedAt) && (
          <div className={BODY}>
            <MessageText links body={message.body} mentions={message.mentions} />
            {message.editedAt && <span className="text-muted text-xs"> (edited)</span>}
          </div>
        )
      )}
      {!deleted && <MessageFiles files={message.files} />}
      {!deleted && (
        <ReactionChips
          reactions={message.reactions}
          canReact={canReact}
          onToggle={(emoji, on) => onReact(message.id, emoji, on)}
          onWho={() => onWho(message.id)}
        />
      )}
      {onReply && message.thread && message.thread.replyCount > 0 && (
        <Replies thread={message.thread} onOpen={() => onReply(message.id)} />
      )}
      {/* Hidden, it takes no tap: a finger on the corner of a message must not delete it. */}
      {!deleted && !editing && (canReact || onAsk || canReply || canEdit || canDelete) && (
        <div className="surface-panel pointer-events-none absolute top-0 right-2 z-10 flex rounded-lg! p-0.5! opacity-0 group-focus-within:pointer-events-auto group-focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100">
          {canReact && (
            <button
              type="button"
              className={TOOL}
              aria-label="Add reaction"
              title="Add reaction"
              onClick={() => onAddReaction(message.id)}
            >
              <FaceSmileIcon className="size-4" />
            </button>
          )}
          {onAsk && (
            <button
              type="button"
              className={TOOL}
              aria-label="Ask Echo about this"
              title="Ask Echo about this"
              onClick={() => onAsk(message)}
            >
              <RobotOutlineIcon className="size-4" />
            </button>
          )}
          {canReply && (
            <button
              type="button"
              className={TOOL}
              aria-label="Reply in thread"
              title="Reply in thread"
              onClick={() => onReply(message.id)}
            >
              <ChatBubbleLeftRightIcon className="size-4" />
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              className={TOOL}
              aria-label="Edit message"
              title="Edit (↑ in an empty box edits your last)"
              onClick={() => onEdit(message.id)}
            >
              <PencilIcon className="size-4" />
            </button>
          )}
          {canDelete && (
            <button
              type="button"
              className={TOOL}
              aria-label="Delete message"
              title="Delete"
              onClick={() => onDelete(message)}
            >
              <TrashIcon className="size-4" />
            </button>
          )}
        </div>
      )}
    </li>
  )
})

/** A message still on its way, or one that did not get there. */
export const UnsentRow = memo(function UnsentRow({
  unsent,
  author,
  grouped,
  onRetry,
}: {
  unsent: Unsent
  author: Author
  grouped: boolean
  onRetry: (unsent: Unsent) => void
}) {
  return (
    <li data-row={unsent.clientId} className="px-3 py-0.5">
      <Frame author={author} at={unsent.createdAt} grouped={grouped} />
      {unsent.about && (
        <p className="truncate pl-9 text-muted text-xs">{aboutWords(unsent.about)}</p>
      )}
      <div className={`${BODY} ${unsent.failed ? '' : 'text-muted'}`}>
        <MessageText links body={unsent.body} mentions={unsent.mentions} />
        {!unsent.failed && <span className="sr-only"> (sending)</span>}
      </div>
      <MessageFiles files={unsent.files ?? []} />
      {unsent.failed && (
        <div className="flex items-center gap-2 pl-9 text-error text-xs">
          <ExclamationCircleIcon className="size-4" aria-hidden />
          <span>Not sent</span>
          {unsent.reason && <span>{unsent.reason}</span>}
          <button
            type="button"
            className="btn btn-outline btn-xs pointer-coarse:min-h-11"
            onClick={() => onRetry(unsent)}
          >
            Retry
          </button>
        </div>
      )}
    </li>
  )
})
