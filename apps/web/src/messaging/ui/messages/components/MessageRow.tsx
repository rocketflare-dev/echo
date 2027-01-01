import {
  ChatBubbleLeftRightIcon,
  CheckBadgeIcon,
  ChevronRightIcon,
  ExclamationCircleIcon,
  FaceSmileIcon,
  FlagIcon,
  PencilIcon,
  TrashIcon,
} from '@heroicons/react/24/outline'
import { formatDateTime, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Decision, DecisionMark } from '@rocketflare/shared/decisions/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { aboutWords, authorName } from '@rocketflare/shared/messages/words'
import { memo, useState } from 'react'
import { RobotOutlineIcon } from '@/ask-echo/ui/public'
import { AppLabel, ViaLine } from '../../apps/AppLabel'
import { MessageCard } from '../../apps/MessageCard'
import { BLOCKED_TOGGLE, BlockedLine } from '../../blocking/BlockedLine'
import { DecisionChip } from '../../decisions/DecisionChip'
import { SuggestionBox } from '../../decisions/SuggestionBox'
import { AboutLink } from '../../echo/AboutLine'
import { EchoBody } from '../../echo/EchoBody'
import { AssistantLabel, EchoAvatar } from '../../echo/EchoIdentity'
import { EchoSpent } from '../../echo/EchoSpent'
import type { MentionChannel } from '../../editor/useSuggestions'
import { MessageFiles } from '../../files/MessageFiles'
import { type Standing, StandingUnderPicture } from '../../guests/StandingBadge'
import { MessageText } from '../../mentions/MessageText'
import { PersonAvatar } from '../../people/PersonAvatar'
import { PERSON_NAME, PersonButton } from '../../people/PersonButton'
import { StatusEmoji } from '../../presence/Presence'
import { ReactionChips } from '../../reactions/ReactionChips'
import type { Unsent } from '../hooks/useLocalState'
import { LinkCards } from './LinkCards'

export interface Author {
  id: string
  name: string | null
  avatarUrl: string | null
}

/** The name and time a run of one person's messages shares; a grouped row only indents. */
function Frame({
  author,
  echo = null,
  app = false,
  via,
  at,
  grouped,
  standing,
  spentOn,
}: {
  author: Author | null
  echo?: object | null
  /** An app wrote it: it has no profile, status or standing. */
  app?: boolean
  /** The app a person posted it through. */
  via?: string
  at: Date
  grouped: boolean
  /** Said of the author under their picture. */
  standing?: Standing
  /** An answer of Echo's, to say what it cost. */
  spentOn?: Message
}) {
  if (grouped) return null
  const name = authorName({ author, echo })
  return (
    <div className="relative flex flex-wrap items-baseline gap-x-2 pt-2 pl-9">
      {/* Picture and name are one button, so one stop for the keyboard. Echo and apps have no profile. */}
      <PersonButton userId={echo || app ? null : author?.id} className="text-sm font-semibold">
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
      {app && <AppLabel />}
      <StandingUnderPicture of={standing} />
      {!echo && !app && <StatusEmoji userId={author?.id} />}
      <time className="text-muted text-xs tabular-nums" dateTime={at.toISOString()}>
        {formatDateTime(at)}
      </time>
      <ViaLine via={via} />
      {spentOn && <EchoSpent message={spentOn} />}
    </div>
  )
}

/** As tall as the picture and the word under it, or the next row's hover would paint over the word. */
const rowHeight = (standing: Standing | undefined, grouped: boolean) =>
  standing && !grouped ? 'min-h-15' : ''

const BODY = 'message-text whitespace-pre-wrap break-words pl-9 text-sm'
/** A card lays itself out: the line breaks of its own parts are kept inside it. */
const CARD = 'min-w-0 pl-9 text-sm'

/** What a row uses of its channel. None of it moves when a message arrives, so the other rows stay as they are. */
export type RowChannel = Pick<Channel, 'isMember'> & MentionChannel

interface MessageRowProps {
  channel: RowChannel
  message: Message
  grouped: boolean
  /** Its author is someone the reader blocked: covered until shown. */
  blocked?: boolean
  /** The message a link points at. */
  target?: boolean
  /** A thread's original: its place counts in the channel, not in the thread's list. */
  isRoot?: boolean
  canEdit: boolean
  canDelete: boolean
  /** It is in the message box, being changed. */
  editing: boolean
  onEdit: (message: Message) => void
  onDelete: (message: Message) => void
  /** Told when its buttons come up, where what may be done with it has to be asked first. */
  onTools?: () => void
  /** Absent inside a thread, where there is nothing further to open. */
  onReply?: (id: string) => void
  onReact: (id: string, emoji: string, on: boolean) => void
  onAddReaction: (id: string) => void
  /** Absent where this message cannot be asked about. */
  onAsk?: (message: Message) => void
  /** Absent for one's own message. */
  onReport?: (message: Message) => void
  onWho: (id: string) => void
  /** Absent where this message cannot be recorded as a decision. */
  onDecide?: (message: Message) => void
  /** Echo noticed a decision in it, and nobody has answered. */
  suggestion?: Decision
  onNotADecision?: (decision: Decision) => void
  /** It is a recorded decision. */
  mark?: DecisionMark
  onShowDecision?: (id: string) => void
}

const TOOL = 'btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** "3 replies" under an original, marked when the reader has some to read. Its frame, the time and the arrow come with the mouse. */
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
        className="thread-row -ml-[5px] flex w-full max-w-xl items-center gap-2 rounded-lg border p-1 pr-2 text-left text-sm pointer-coarse:min-h-11"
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
        {/* A dot and a word: never colour alone. */}
        {thread.unread && (
          <span className="flex items-center gap-1">
            <span aria-hidden="true" className="h-2 w-2 rounded-full bg-primary" />
            New
          </span>
        )}
        <span
          className="thread-more min-w-0 truncate text-muted tabular-nums"
          title={formatDateTime(thread.lastReplyAt)}
        >
          Last reply {timeAgo(thread.lastReplyAt)}
        </span>
        <ChevronRightIcon
          aria-hidden="true"
          className="thread-more ml-auto size-4 shrink-0 text-muted"
        />
      </button>
    </div>
  )
}

export const MessageRow = memo(function MessageRow({
  channel,
  message,
  grouped,
  blocked = false,
  target = false,
  isRoot = false,
  canEdit,
  canDelete,
  editing,
  onEdit,
  onDelete,
  onTools,
  onReply,
  onReact,
  onAddReaction,
  onAsk,
  onReport,
  onWho,
  onDecide,
  suggestion,
  onNotADecision,
  mark,
  onShowDecision,
}: MessageRowProps) {
  const deleted = message.deletedAt !== null
  const canReact = channel.isMember
  const canReply = onReply !== undefined && channel.isMember
  const [shown, setShown] = useState(false)
  if (shown && !blocked) setShown(false)
  const covered = blocked && !shown && !deleted
  const chip = !deleted && mark && onShowDecision && (
    <DecisionChip mark={mark} onOpen={onShowDecision} />
  )
  const replies = onReply && message.thread && message.thread.replyCount > 0 && (
    <Replies thread={message.thread} onOpen={() => onReply(message.id)} />
  )
  // Nothing of theirs is in the page: not the words, files or reactions. Others' replies stay reachable.
  if (covered)
    return (
      <li
        data-row={message.id}
        data-seq={isRoot ? undefined : message.seq}
        data-target={target ? '' : undefined}
        aria-current={target ? 'location' : undefined}
        tabIndex={-1}
        className="message-row relative px-3 py-0.5 outline-none"
      >
        <BlockedLine onShow={() => setShown(true)} />
        {replies}
      </li>
    )
  // Each answer of Echo's has its own cost, so its own first line. A covered run has no name above it, so one
  // shown says whose it is.
  const follows = grouped && !blocked && !message.echo
  const standing = message.app ? undefined : message.authorIs
  return (
    <li
      data-row={message.id}
      data-seq={isRoot ? undefined : message.seq}
      data-target={target ? '' : undefined}
      data-editing={editing ? '' : undefined}
      aria-current={target ? 'location' : undefined}
      // A finger has no hover: a tap focuses the message, which shows its buttons over it.
      tabIndex={-1}
      onPointerEnter={onTools}
      onFocus={onTools}
      className={`message-row relative px-3 py-0.5 outline-none ${rowHeight(standing, follows)}`}
      title={grouped ? formatDateTime(message.createdAt) : undefined}
    >
      <Frame
        author={message.author}
        echo={message.echo}
        app={message.app !== undefined}
        via={message.via}
        at={message.createdAt}
        grouped={follows}
        spentOn={message.echo && !deleted ? message : undefined}
        standing={standing}
      />
      {!deleted && message.about && (
        <AboutLink about={message.about} channelId={message.channelId} threadId={message.rootId} />
      )}
      {deleted ? (
        <p className="text-muted pl-9 text-sm italic">Message deleted</p>
      ) : message.echo ? (
        <EchoBody message={message} channel={channel} />
      ) : message.card ? (
        <div className={CARD}>
          {/* No "(edited)": keeping its card up to date is what an app is for. */}
          <MessageCard
            card={message.card}
            mentions={message.mentions}
            picture={message.author?.avatarUrl}
          />
          {chip && <> {chip}</>}
        </div>
      ) : (
        // A message of files alone has no line of text.
        (message.body || message.editedAt) && (
          <div className={BODY}>
            <MessageText links body={message.body} mentions={message.mentions} />
            {message.editedAt && <span className="text-muted text-xs"> (edited)</span>}
            {chip && <> {chip}</>}
          </div>
        )
      )}
      {!deleted && <LinkCards body={message.body} card={message.card} />}
      {!deleted && <MessageFiles files={message.files} sent />}
      {chip && !message.body && !message.editedAt && <div className="pt-1 pl-9">{chip}</div>}
      {!deleted && (
        <ReactionChips
          reactions={message.reactions}
          canReact={canReact}
          onToggle={(emoji, on) => onReact(message.id, emoji, on)}
          onWho={() => onWho(message.id)}
        />
      )}
      {blocked && !deleted && (
        <div className="pl-9">
          <button type="button" className={BLOCKED_TOGGLE} onClick={() => setShown(false)}>
            Hide
          </button>
        </div>
      )}
      {!deleted && suggestion && onDecide && onNotADecision && (
        <SuggestionBox
          decision={suggestion}
          onRecord={() => onDecide(message)}
          onNo={onNotADecision}
        />
      )}
      {replies}
      {/* Hidden, it takes no tap: a finger on the corner of a message must not delete it. */}
      {!deleted &&
        !editing &&
        (canReact || onAsk || onDecide || onReport || canReply || canEdit || canDelete) && (
          <div
            className={`message-tools floating-tools surface-panel pointer-events-none absolute right-2 z-10 flex rounded-lg! p-0.5! opacity-0 pointer-coarse:top-0 ${isRoot ? 'top-0' : '-top-4'}`}
          >
            {canReact && (
              <button
                type="button"
                className={TOOL}
                aria-label="Add reaction"
                title="Add reaction"
                onClick={() => onAddReaction(message.id)}
              >
                <FaceSmileIcon className="size-5" />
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
                <RobotOutlineIcon className="size-5" />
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
                <ChatBubbleLeftRightIcon className="size-5" />
              </button>
            )}
            {onDecide && (
              <button
                type="button"
                className={TOOL}
                aria-label="Record as a decision"
                title="Record as a decision"
                onClick={() => onDecide(message)}
              >
                <CheckBadgeIcon className="size-5" />
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                className={TOOL}
                aria-label="Edit message"
                title="Edit (↑ in an empty box edits your last)"
                onClick={() => onEdit(message)}
              >
                <PencilIcon className="size-5" />
              </button>
            )}
            {onReport && (
              <button
                type="button"
                className={TOOL}
                aria-label={message.echo ? 'Report this answer' : 'Report message'}
                title={message.echo ? 'Report this answer' : 'Report message'}
                onClick={() => onReport(message)}
              >
                <FlagIcon className="size-5" />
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
                <TrashIcon className="size-5" />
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
  standing,
  onRetry,
}: {
  unsent: Unsent
  author: Author
  grouped: boolean
  standing?: Standing
  onRetry: (unsent: Unsent) => void
}) {
  return (
    <li data-row={unsent.clientId} className={`px-3 py-0.5 ${rowHeight(standing, grouped)}`}>
      <Frame author={author} at={unsent.createdAt} grouped={grouped} standing={standing} />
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
          {/* Trying again cannot open a closed direct message. */}
          {!unsent.closed && (
            <button
              type="button"
              className="btn btn-outline btn-xs pointer-coarse:min-h-11"
              onClick={() => onRetry(unsent)}
            >
              Retry
            </button>
          )}
        </div>
      )}
    </li>
  )
})
