import { CheckIcon } from '@heroicons/react/24/outline'
import { MESSAGE_BODY_MAX, type Message } from '@rocketflare/shared/messages/index'
import { type RefObject, useEffect, useState } from 'react'
import type { Draft } from '../../editor/body'
import type { MessageBox } from '../../editor/MessageInput'
import { BoxFrame } from './BoxFrame'
import type { RowChannel } from './MessageRow'

/** The message box while a message is being changed. It takes the place of the one to write in, whose draft waits. */
export function EditComposer({
  channel,
  message,
  saving,
  inputRef,
  onCancel,
  onSave,
}: {
  channel: RowChannel
  message: Message
  saving: boolean
  inputRef: RefObject<MessageBox | null>
  onCancel: () => void
  onSave: (id: string, body: string) => void
}) {
  const [draft, setDraft] = useState<Draft>({
    body: message.body,
    names: message.mentions,
    blank: !message.body.trim(),
  })
  const [changed, setChanged] = useState(false)
  useEffect(() => {
    inputRef.current?.focus()
  }, [inputRef])
  const tooLong = draft.body.length > MESSAGE_BODY_MAX
  const disabled = saving || draft.blank || tooLong
  return (
    <BoxFrame
      channel={channel}
      draft={draft}
      onDraft={next => {
        setDraft(next)
        setChanged(true)
      }}
      boxRef={inputRef}
      label="Edit your message"
      banner={{ says: 'Editing your message', stop: 'Cancel editing', onStop: onCancel }}
      onKey={e => {
        if (e.key !== 'Escape') return false
        e.stopPropagation()
        onCancel()
        return true
      }}
      submit={{ label: 'Save changes', title: 'Save (Enter)', Icon: CheckIcon, disabled }}
      onSubmit={() => {
        if (disabled) return
        if (!changed || draft.body === message.body) onCancel()
        else onSave(message.id, draft.body)
      }}
      problem={tooLong ? 'This message is too long. Shorten it to save.' : null}
    />
  )
}
