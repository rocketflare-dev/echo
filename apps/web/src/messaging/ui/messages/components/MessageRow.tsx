import { ExclamationCircleIcon, PencilIcon, TrashIcon } from '@heroicons/react/24/outline'
import { Avatar, formatDateTime } from '@rocketflare/kit-sdk/ui-kit'
import { MESSAGE_BODY_MAX, type Message } from '@rocketflare/shared/messages/index'
import { memo, useEffect, useRef, useState } from 'react'
import type { Unsent } from '../hooks/useLocalState'

export interface Author {
  id: string
  name: string | null
  avatarUrl: string | null
}

export const authorName = (author: Author | null) =>
  author ? (author.name ?? 'Unnamed') : 'Someone who left'

/** The name and time a run of one person's messages shares; a grouped row only indents. */
function Frame({ author, at, grouped }: { author: Author | null; at: Date; grouped: boolean }) {
  if (grouped) return null
  const name = authorName(author)
  return (
    <div className="flex items-center gap-2 pt-2">
      <Avatar person={{ id: author?.id ?? 'gone', name, avatarUrl: author?.avatarUrl }} size="sm" />
      <span className="text-sm font-semibold">{name}</span>
      <time className="text-muted text-xs tabular-nums" dateTime={at.toISOString()}>
        {formatDateTime(at)}
      </time>
    </div>
  )
}

const BODY = 'whitespace-pre-wrap break-words pl-9 text-sm'

interface MessageRowProps {
  message: Message
  grouped: boolean
  canEdit: boolean
  canDelete: boolean
  editing: boolean
  saving: boolean
  onEdit: (id: string) => void
  onCancelEdit: () => void
  onSave: (id: string, body: string) => void
  onDelete: (message: Message) => void
}

function Editor({
  message,
  saving,
  onCancel,
  onSave,
}: {
  message: Message
  saving: boolean
  onCancel: () => void
  onSave: (id: string, body: string) => void
}) {
  const [text, setText] = useState(message.body)
  const field = useRef<HTMLTextAreaElement>(null)
  useEffect(() => {
    const el = field.current
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
  }, [])
  const save = () => {
    if (!text.trim() || saving) return
    if (text === message.body) onCancel()
    else onSave(message.id, text)
  }
  return (
    <div className="pl-9">
      <textarea
        ref={field}
        aria-label="Edit your message"
        className="textarea textarea-sm w-full field-sizing-content max-h-40"
        maxLength={MESSAGE_BODY_MAX}
        value={text}
        onChange={e => setText(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.preventDefault()
            e.stopPropagation()
            onCancel()
          } else if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            save()
          }
        }}
      />
      <div className="mt-1 flex gap-2">
        <button
          type="button"
          className="btn btn-primary btn-xs pointer-coarse:min-h-11"
          title="Save (Enter)"
          disabled={saving || !text.trim()}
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

export const MessageRow = memo(function MessageRow({
  message,
  grouped,
  canEdit,
  canDelete,
  editing,
  saving,
  onEdit,
  onCancelEdit,
  onSave,
  onDelete,
}: MessageRowProps) {
  const deleted = message.deletedAt !== null
  return (
    <li
      data-row={message.id}
      data-seq={message.seq}
      className="group relative px-3 py-0.5"
      title={grouped ? formatDateTime(message.createdAt) : undefined}
    >
      <Frame author={message.author} at={message.createdAt} grouped={grouped} />
      {deleted ? (
        <p className="text-muted pl-9 text-sm italic">Message deleted</p>
      ) : editing ? (
        <Editor message={message} saving={saving} onCancel={onCancelEdit} onSave={onSave} />
      ) : (
        <p className={BODY}>
          {message.body}
          {message.editedAt && <span className="text-muted text-xs"> (edited)</span>}
        </p>
      )}
      {!deleted && !editing && (canEdit || canDelete) && (
        <div className="surface-panel absolute top-0 right-2 flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:static pointer-coarse:justify-end pointer-coarse:opacity-100">
          {canEdit && (
            <button
              type="button"
              className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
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
              className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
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
      <p className={`${BODY} ${unsent.failed ? '' : 'text-muted'}`}>
        {unsent.body}
        {!unsent.failed && <span className="sr-only"> (sending)</span>}
      </p>
      {unsent.failed && (
        <div className="flex items-center gap-2 pl-9 text-error text-xs">
          <ExclamationCircleIcon className="size-4" aria-hidden />
          <span>Not sent</span>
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
