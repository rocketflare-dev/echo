import { PaperAirplaneIcon } from '@heroicons/react/24/outline'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import type { RefObject } from 'react'
import { useDraftText } from '../hooks/useLocalState'

/** The message box. Its draft is the channel's own, and typing redraws nothing but the box. */
export function Composer({
  channelId,
  label,
  inputRef,
  onSend,
  onEditLast,
}: {
  channelId: string
  label: string
  inputRef: RefObject<HTMLTextAreaElement | null>
  onSend: (body: string) => void
  onEditLast: () => void
}) {
  const [draft, setDraft] = useDraftText(channelId)
  const send = () => {
    if (!draft.trim()) return
    onSend(draft)
    setDraft('')
  }
  return (
    <form
      className="flex items-end gap-2 p-3 pt-1"
      onSubmit={e => {
        e.preventDefault()
        send()
      }}
    >
      <textarea
        ref={inputRef}
        aria-label={label}
        placeholder={label}
        rows={1}
        maxLength={MESSAGE_BODY_MAX}
        className="textarea textarea-sm min-h-9 max-h-40 flex-1 resize-none field-sizing-content pointer-coarse:min-h-11"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            send()
          } else if (e.key === 'ArrowUp' && draft === '') {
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
        disabled={!draft.trim()}
      >
        <PaperAirplaneIcon className="size-4" />
      </button>
    </form>
  )
}
