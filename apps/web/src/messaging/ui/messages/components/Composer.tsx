import { ArrowUpIcon, AtSymbolIcon, FaceSmileIcon, XMarkIcon } from '@heroicons/react/24/outline'
import type { About } from '@rocketflare/shared/ask-about/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { MessageFile } from '@rocketflare/shared/files/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { type RefObject, useEffect, useState } from 'react'
import { ChannelIcon } from '../../channels/ChannelIcon'
import { useChannelMembers } from '../../channels/hooks/useChannels'
import { channelTitle } from '../../channels/names'
import { aboutWords } from '../../echo/AboutLine'
import { EMPTY_DRAFT } from '../../editor/body'
import { type MessageBox, MessageInput } from '../../editor/MessageInput'
import { addFiles, attachmentsOf, clearFiles, useAttachments } from '../../files/attachments'
import { AttachButton, ComposerFiles } from '../../files/ComposerFiles'
import { pastedFiles } from '../../files/paste'
import { EmojiPicker } from '../../reactions/EmojiPicker'
import { recall, remember } from '../../remember'
import { isTouch } from '../../touch'
import { useSayTyping } from '../../typing/typing'
import { useAsking, useDraft } from '../hooks/useLocalState'

/** Whether this browser shows the formatting buttons. */
const FORMATTING = 'echo:formatting'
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
  const [choosing, setChoosing] = useState(false)
  const [formatting, setFormatting] = useState(
    () => (recall(FORMATTING) ?? (isTouch() ? 'off' : 'on')) === 'on'
  )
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
      <form
        className="p-3 pt-1"
        onSubmit={e => {
          e.preventDefault()
          send()
        }}
      >
        <div className="composer rounded-xl border">
          {asking && (
            <div className="flex items-center gap-1 pt-1.5 pr-1.5 pl-3">
              <p className="min-w-0 flex-1 truncate text-muted text-xs">
                {aboutWords(asking.about)}
              </p>
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-circle pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label="Stop asking about this message"
                title="Stop asking about this message"
                onClick={() => {
                  setAsking(null)
                  inputRef.current?.focus()
                }}
              >
                <XMarkIcon aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}
          <div className="px-3 pt-2.5">
            <MessageInput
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
              toolbar={formatting}
              className="message-text block max-h-60 min-h-6 w-full overflow-y-auto text-sm outline-none"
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
              onPaste={e => {
                // Echo reads text only.
                const files = channel.withEcho ? [] : pastedFiles(e.clipboardData)
                if (files.length) addFiles(box, files)
                return files.length > 0
              }}
              onKey={e => {
                if (e.key !== 'ArrowUp' || draft.body !== '') return false
                onEditLast()
                return true
              }}
              onEnter={send}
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
            <button
              type="button"
              className={TOOL}
              aria-label="Formatting"
              aria-pressed={formatting}
              title={formatting ? 'Hide formatting' : 'Show formatting'}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                setFormatting(!formatting)
                remember(FORMATTING, formatting ? 'off' : 'on')
              }}
            >
              <span aria-hidden="true" className="font-semibold text-sm">
                Aa
              </span>
            </button>
            {!channel.withEcho && (
              <button
                type="button"
                className={TOOL}
                aria-label="Mention someone"
                title="Mention someone"
                onClick={() => inputRef.current?.insert('@')}
              >
                <AtSymbolIcon aria-hidden="true" className="size-5" />
              </button>
            )}
            <button
              type="submit"
              className="composer-send btn btn-primary btn-sm btn-square ml-auto pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              aria-label="Send message"
              title="Send (Enter). Shift+Enter adds a line"
              disabled={!uploaded || (draft.blank && !items.length)}
            >
              <ArrowUpIcon aria-hidden="true" className="size-4 stroke-2" />
            </button>
          </div>
        </div>
        {tooLong && (
          <p role="alert" className="pt-1 text-error text-xs">
            This message is too long. Shorten it to send.
          </p>
        )}
      </form>
      {/* A form of its own, so not inside this one. */}
      {choosing && (
        <EmojiPicker
          title="Add an emoji"
          onPick={emoji => {
            setChoosing(false)
            inputRef.current?.insert(emoji)
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}
