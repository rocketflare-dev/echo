import { PaperAirplaneIcon } from '@heroicons/react/24/outline'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { type RefObject, useState } from 'react'
import { useChannelMembers } from '../../channels/hooks/useChannels'
import { addFiles, attachmentsOf, clearFiles, useAttachments } from '../../files/attachments'
import { AttachButton, ComposerFiles } from '../../files/ComposerFiles'
import { pastedFiles } from '../../files/paste'
import { toWire } from '../../mentions/draft'
import { MentionInput } from '../../mentions/MentionInput'
import { useDraft } from '../hooks/useLocalState'

/** The message box. Its draft is the channel's or thread's own; typing redraws nothing else. */
export function Composer({
  channel,
  rootId,
  label,
  inputRef,
  onSend,
  onEditLast,
}: {
  channel: Channel
  rootId: string | null
  label: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  onSend: (
    body: string,
    mentions: { id: string; name: string | null }[],
    files: MessageFile[]
  ) => void
  onEditLast: () => void
}) {
  const [draft, setDraft] = useDraft(channel.id, rootId)
  const [tooLong, setTooLong] = useState(false)
  // Only to name the mentioned while the message is on its way.
  const members = useChannelMembers(channel.id, draft.mentions.length > 0)
  const { box, items, refused } = useAttachments(channel.id, rootId)
  const uploaded = items.every(one => one.status === 'done')
  const send = () => {
    // As the cache has them now: a render can be a tick behind.
    const chosen = attachmentsOf(box).items
    if (chosen.some(one => one.status !== 'done')) return
    const files = chosen.flatMap(one => (one.file ? [one.file] : []))
    const written = draft.text.trim() !== ''
    if (!written && !files.length) return
    const body = written ? toWire(draft) : ''
    if (body.length > MESSAGE_BODY_MAX) return setTooLong(true)
    const names = draft.mentions.map(span => ({
      id: span.target,
      name:
        members.data?.items.find(p => p.id === span.target)?.name ??
        draft.text.slice(span.start + 1, span.end),
    }))
    onSend(body, names, files)
    clearFiles(box)
    setDraft({ text: '', mentions: [] })
    setTooLong(false)
  }
  return (
    <form
      className="p-3 pt-1"
      onSubmit={e => {
        e.preventDefault()
        send()
      }}
    >
      <ComposerFiles
        box={box}
        items={items}
        refused={refused}
        onRemoved={() => inputRef.current?.focus()}
      />
      <div className="flex items-end gap-2">
        <AttachButton box={box} />
        <MentionInput
          channel={channel}
          draft={draft}
          onDraft={setDraft}
          inputRef={inputRef}
          aria-label={label}
          placeholder={label}
          rows={1}
          className="textarea textarea-sm min-h-9 max-h-40 w-full resize-none field-sizing-content pointer-coarse:min-h-11"
          onPaste={e => {
            const files = pastedFiles(e.clipboardData)
            if (!files.length) return
            e.preventDefault()
            addFiles(box, files)
          }}
          onKeyDown={e => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              send()
            } else if (e.key === 'ArrowUp' && draft.text === '') {
              e.preventDefault()
              onEditLast()
            }
          }}
        />
        <button
          type="submit"
          className="btn btn-primary btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="Send message"
          title="Send (Enter). Shift+Enter adds a line"
          disabled={!uploaded || (!draft.text.trim() && !items.length)}
        >
          <PaperAirplaneIcon className="size-4" />
        </button>
      </div>
      {tooLong && (
        <p role="alert" className="pt-1 text-error text-xs">
          This message is too long. Shorten it to send.
        </p>
      )}
    </form>
  )
}
