import { ArrowUpIcon, AtSymbolIcon, FaceSmileIcon } from '@heroicons/react/24/outline'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { type RefObject, useRef, useState } from 'react'
import { ChannelIcon } from '../../channels/ChannelIcon'
import { useChannelMembers } from '../../channels/hooks/useChannels'
import { channelTitle } from '../../channels/names'
import { addFiles, attachmentsOf, clearFiles, useAttachments } from '../../files/attachments'
import { AttachButton, ComposerFiles } from '../../files/ComposerFiles'
import { pastedFiles } from '../../files/paste'
import { toWire } from '../../mentions/draft'
import { MentionInput } from '../../mentions/MentionInput'
import { EmojiPicker } from '../../reactions/EmojiPicker'
import { useSayTyping } from '../../typing/typing'
import { useDraft } from '../hooks/useLocalState'

const TOOL = 'btn btn-ghost btn-sm btn-circle pointer-coarse:min-h-11 pointer-coarse:min-w-11'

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
  const [choosing, setChoosing] = useState(false)
  const insert = useRef<(added: string) => void>(null)
  // Only to name the mentioned while the message is on its way.
  const members = useChannelMembers(channel.id, draft.mentions.length > 0)
  const { box, items, refused } = useAttachments(channel.id, rootId)
  const uploaded = items.every(one => one.status === 'done')
  const typing = useSayTyping(channel.id, rootId, !channel.withEcho)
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
    typing.stopped()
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
      <div className="composer rounded-xl border">
        <div className="relative px-3 pt-2.5">
          {draft.text === '' && (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-3 flex items-center gap-1 text-muted text-sm"
            >
              {rootId || channel.withEcho ? (
                label
              ) : (
                <>
                  Message {channel.kind !== 'dm' && <ChannelIcon kind={channel.kind} />}
                  <span className="truncate">{channelTitle(channel)}</span>
                </>
              )}
            </span>
          )}
          <MentionInput
            channel={channel}
            draft={draft}
            onDraft={next => {
              if (!next.text.trim()) typing.stopped()
              else if (next.text !== draft.text) typing.typed()
              setDraft(next)
            }}
            inputRef={inputRef}
            insertRef={insert}
            asksEcho
            aria-label={label}
            rows={1}
            className="block max-h-40 min-h-6 w-full resize-none bg-transparent text-sm outline-none field-sizing-content"
            onPaste={e => {
              // Echo reads text only.
              const files = channel.withEcho ? [] : pastedFiles(e.clipboardData)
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
        </div>
        <div className="px-3 pt-2 empty:hidden">
          <ComposerFiles
            box={box}
            items={items}
            refused={refused}
            onRemoved={() => inputRef.current?.focus()}
          />
        </div>
        <div className="flex items-center gap-1 px-1.5 pb-1.5">
          {!channel.withEcho && <AttachButton box={box} />}
          <button
            type="button"
            className={TOOL}
            aria-label="Add an emoji"
            title="Add an emoji"
            onClick={() => setChoosing(true)}
          >
            <FaceSmileIcon aria-hidden="true" className="size-5" />
          </button>
          {!channel.withEcho && (
            <button
              type="button"
              className={TOOL}
              aria-label="Mention someone"
              title="Mention someone"
              onClick={() => insert.current?.('@')}
            >
              <AtSymbolIcon aria-hidden="true" className="size-5" />
            </button>
          )}
          <button
            type="submit"
            className="composer-send btn btn-primary btn-sm btn-square ml-auto pointer-coarse:min-h-11 pointer-coarse:min-w-11"
            aria-label="Send message"
            title="Send (Enter). Shift+Enter adds a line"
            disabled={!uploaded || (!draft.text.trim() && !items.length)}
          >
            <ArrowUpIcon aria-hidden="true" className="size-4 stroke-2" />
          </button>
        </div>
      </div>
      {choosing && (
        <EmojiPicker
          title="Add an emoji"
          onPick={emoji => {
            setChoosing(false)
            insert.current?.(emoji)
          }}
          onClose={() => setChoosing(false)}
        />
      )}
      {tooLong && (
        <p role="alert" className="pt-1 text-error text-xs">
          This message is too long. Shorten it to send.
        </p>
      )}
    </form>
  )
}
