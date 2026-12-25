import { PaperAirplaneIcon } from '@heroicons/react/24/outline'
import type { Channel } from '@rocketflare/shared/channels/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { type RefObject, useState } from 'react'
import { useChannelMembers } from '../../channels/hooks/useChannels'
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
  onSend: (body: string, mentions: { id: string; name: string | null }[]) => void
  onEditLast: () => void
}) {
  const [draft, setDraft] = useDraft(channel.id, rootId)
  const [tooLong, setTooLong] = useState(false)
  // Only to name the mentioned while the message is on its way.
  const members = useChannelMembers(channel.id, draft.mentions.length > 0)
  const send = () => {
    if (!draft.text.trim()) return
    const body = toWire(draft)
    if (body.length > MESSAGE_BODY_MAX) return setTooLong(true)
    const names = draft.mentions.map(span => ({
      id: span.target,
      name:
        members.data?.items.find(p => p.id === span.target)?.name ??
        draft.text.slice(span.start + 1, span.end),
    }))
    onSend(body, names)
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
      <div className="flex items-end gap-2">
        <MentionInput
          channel={channel}
          draft={draft}
          onDraft={setDraft}
          inputRef={inputRef}
          aria-label={label}
          placeholder={label}
          rows={1}
          className="textarea textarea-sm min-h-9 max-h-40 w-full resize-none field-sizing-content pointer-coarse:min-h-11"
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
          disabled={!draft.text.trim()}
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
