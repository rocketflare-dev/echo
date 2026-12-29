import { ArrowUpIcon } from '@heroicons/react/24/outline'
import type { About } from '@rocketflare/shared/ask-about/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { aboutWords } from '@rocketflare/shared/messages/words'
import { type RefObject, useEffect, useState } from 'react'
import { ChannelIcon } from '../../channels/ChannelIcon'
import { useChannelMembers } from '../../channels/hooks/useChannels'
import { channelTitle } from '../../channels/names'
import { EMPTY_DRAFT } from '../../editor/body'
import type { MessageBox } from '../../editor/MessageInput'
import {
  addFiles,
  attachmentsOf,
  clearFiles,
  FILES_NOT_ALLOWED,
  refuseFiles,
  useAttachments,
} from '../../files/attachments'
import { AttachButton, ComposerFiles } from '../../files/ComposerFiles'
import { pastedFiles } from '../../files/paste'
import { useIsGuest } from '../../guests/useIsGuest'
import { useSayTyping } from '../../typing/typing'
import { useAsking, useDraft } from '../hooks/useLocalState'
import { BoxFrame } from './BoxFrame'

/** The message box: the words above, what can be added to them below. Its draft is the channel's or thread's own; typing redraws nothing else. */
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
  inputRef: RefObject<MessageBox | null>
  onSend: (
    body: string,
    mentions: { id: string; name: string | null }[],
    files: MessageFile[],
    about?: About
  ) => void
  onEditLast: () => void
}) {
  const [draft, setDraft] = useDraft(channel.id, rootId)
  const [tooLong, setTooLong] = useState(false)
  const { asking, set: setAsking, current: aboutNow } = useAsking(channel.id, rootId)
  // Asked of a message, from its button: here, or in the channel as this thread was opening.
  useEffect(() => {
    if (!asking?.asked) return
    setAsking({ about: asking.about, asked: false })
    inputRef.current?.askEcho()
  }, [asking, setAsking, inputRef])
  // Only to name the mentioned while the message is on its way.
  const members = useChannelMembers(channel.id, draft.names.length > 0)
  const { box, items, refused } = useAttachments(channel.id, rootId)
  const uploaded = items.every(one => one.status === 'done')
  const typing = useSayTyping(channel.id, rootId, !channel.withEcho)
  const guest = useIsGuest()
  const guestSaysEcho = guest && /(^|\s)(@echo\b|<@echo>)/i.test(draft.body)
  const send = () => {
    // As the cache has them now: a render can be a tick behind.
    const chosen = attachmentsOf(box).items
    if (chosen.some(one => one.status !== 'done')) return
    const files = chosen.flatMap(one => (one.file ? [one.file] : []))
    if (draft.blank && !files.length) return
    const body = draft.blank ? '' : draft.body
    if (body.length > MESSAGE_BODY_MAX) return setTooLong(true)
    const names = draft.names.map(one => ({
      id: one.id,
      name: members.data?.items.find(p => p.id === one.id)?.name ?? one.name,
    }))
    typing.stopped()
    onSend(body, names, files, aboutNow())
    setAsking(null)
    clearFiles(box)
    inputRef.current?.clear()
    // Told by the box too, but a second Enter can come first.
    setDraft(EMPTY_DRAFT)
    setTooLong(false)
  }
  return (
    <>
      <p role="status" className="px-4 pt-1 text-muted text-xs empty:hidden">
        {guestSaysEcho && 'Guests cannot ask Echo. This will post as an ordinary message.'}
      </p>
      <BoxFrame
        channel={channel}
        draft={draft}
        onDraft={next => {
          if (next.blank) typing.stopped()
          else if (next.body !== draft.body) typing.typed()
          setDraft(next)
        }}
        boxRef={inputRef}
        asksEcho
        label={label}
        placeholder={
          rootId || channel.withEcho ? (
            label
          ) : (
            <>
              Message {channel.kind !== 'dm' && <ChannelIcon kind={channel.kind} />}
              <span className="truncate">{channelTitle(channel)}</span>
            </>
          )
        }
        banner={
          asking && {
            says: aboutWords(asking.about),
            stop: 'Stop asking about this message',
            onStop: () => {
              setAsking(null)
              inputRef.current?.focus()
            },
          }
        }
        onPaste={e => {
          // Echo reads text only.
          const files = channel.withEcho ? [] : pastedFiles(e.clipboardData)
          if (files.length) {
            if (channel.mayUpload === false) refuseFiles(box, FILES_NOT_ALLOWED)
            else addFiles(box, files)
          }
          return files.length > 0
        }}
        onKey={e => {
          if (e.key !== 'ArrowUp' || draft.body !== '') return false
          onEditLast()
          return true
        }}
        attach={!channel.withEcho && channel.mayUpload !== false && <AttachButton box={box} />}
        files={
          <ComposerFiles
            box={box}
            items={items}
            refused={refused}
            onRemoved={() => inputRef.current?.focus()}
          />
        }
        submit={{
          label: 'Send message',
          title: 'Send (Enter). Shift+Enter adds a line',
          Icon: ArrowUpIcon,
          disabled: !uploaded || (draft.blank && !items.length),
        }}
        onSubmit={send}
        problem={tooLong ? 'This message is too long. Shorten it to send.' : null}
      />
    </>
  )
}
