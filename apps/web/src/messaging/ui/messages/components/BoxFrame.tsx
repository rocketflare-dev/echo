import {
  AtSymbolIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FaceSmileIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import type { Editor } from '@tiptap/react'
import {
  type ComponentProps,
  type ComponentType,
  type ReactNode,
  type RefObject,
  useState,
} from 'react'
import { LinkModal } from '../../editor/LinkModal'
import { type MessageBox, MessageInput } from '../../editor/MessageInput'
import { Toolbar } from '../../editor/Toolbar'
import { EmojiPicker } from '../../reactions/EmojiPicker'
import { recall, remember } from '../../remember'
import { isTouch } from '../../touch'

/** Whether this browser shows the formatting buttons. */
const FORMATTING = 'echo:formatting'
const TOOL =
  'btn btn-ghost btn-sm btn-circle shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11'

/** The message box as it looks, to write in or to change a message: the words above, what can be done to them below. */
export function BoxFrame({
  banner,
  attach,
  files,
  submit: { label, title, Icon, disabled },
  onSubmit,
  problem,
  boxRef,
  ...input
}: Omit<
  ComponentProps<typeof MessageInput>,
  'boxRef' | 'className' | 'onEditor' | 'onEnter' | 'onLink'
> & {
  boxRef: RefObject<MessageBox | null>
  /** What this message is about, over the words, with a button that ends it. */
  banner?: { says: string; stop: string; onStop: () => void } | null
  attach?: ReactNode
  files?: ReactNode
  submit: {
    label: string
    title: string
    Icon: ComponentType<{ className?: string }>
    disabled: boolean
  }
  onSubmit: () => void
  problem: string | null
}) {
  const [choosing, setChoosing] = useState(false)
  const [linking, setLinking] = useState(false)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [formatting, setFormatting] = useState(
    () => (recall(FORMATTING) ?? (isTouch() ? 'off' : 'on')) === 'on'
  )
  return (
    <>
      <form
        className="p-3 pt-1"
        onSubmit={e => {
          e.preventDefault()
          onSubmit()
        }}
      >
        <div className="composer rounded-xl border">
          {banner && (
            <div className="flex items-center gap-1 pt-1.5 pr-1.5 pl-3">
              <p className="min-w-0 flex-1 truncate text-muted text-xs">{banner.says}</p>
              <button
                type="button"
                className="btn btn-ghost btn-xs btn-circle pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label={banner.stop}
                title={banner.stop}
                onClick={banner.onStop}
              >
                <XMarkIcon aria-hidden="true" className="size-4" />
              </button>
            </div>
          )}
          <div className="px-3 pt-2.5">
            <MessageInput
              {...input}
              boxRef={boxRef}
              onEditor={setEditor}
              onLink={() => setLinking(true)}
              onEnter={onSubmit}
              className="message-text block max-h-60 min-h-6 w-full overflow-y-auto text-sm outline-none"
            />
          </div>
          <div className="px-3 pt-2 empty:hidden">{files}</div>
          <div className="@container flex items-center gap-1 px-1.5 pb-1.5">
            {/* Out of the way of the formatting where both do not fit. */}
            <div className={`flex items-center gap-1 ${formatting ? '@max-md:hidden' : ''}`}>
              {attach}
              <button
                type="button"
                className={TOOL}
                aria-label="Add an emoji"
                title="Add an emoji"
                onClick={() => setChoosing(true)}
              >
                <FaceSmileIcon aria-hidden="true" className="size-5" />
              </button>
              {!input.channel.withEcho && (
                <button
                  type="button"
                  className={TOOL}
                  aria-label="Mention someone"
                  title="Mention someone"
                  onClick={() => boxRef.current?.insert('@')}
                >
                  <AtSymbolIcon aria-hidden="true" className="size-5" />
                </button>
              )}
              <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-base-300" />
            </div>
            <button
              type="button"
              className={`btn btn-ghost btn-sm shrink-0 gap-1 px-2 pointer-coarse:min-h-11 ${formatting ? 'bg-base-300' : ''}`}
              aria-label="Formatting"
              aria-expanded={formatting}
              title={formatting ? 'Hide formatting' : 'Show formatting'}
              onMouseDown={e => e.preventDefault()}
              onClick={() => {
                setFormatting(!formatting)
                remember(FORMATTING, formatting ? 'off' : 'on')
              }}
            >
              <span aria-hidden="true">Aa</span>
              {formatting ? (
                <ChevronLeftIcon aria-hidden="true" className="size-3" />
              ) : (
                <ChevronRightIcon aria-hidden="true" className="size-3" />
              )}
            </button>
            {formatting && editor && <Toolbar editor={editor} onLink={() => setLinking(true)} />}
            <button
              type="submit"
              className="composer-send btn btn-primary btn-sm btn-square ml-auto shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11"
              aria-label={label}
              title={title}
              disabled={disabled}
            >
              <Icon className="size-4 stroke-2" />
            </button>
          </div>
        </div>
        {problem && (
          <p role="alert" className="pt-1 text-error text-xs">
            {problem}
          </p>
        )}
      </form>
      {/* Forms of their own, so not inside this one. */}
      {linking && editor && <LinkModal editor={editor} onClose={() => setLinking(false)} />}
      {choosing && (
        <EmojiPicker
          title="Add an emoji"
          onPick={emoji => {
            setChoosing(false)
            boxRef.current?.insert(emoji)
          }}
          onClose={() => setChoosing(false)}
        />
      )}
    </>
  )
}
