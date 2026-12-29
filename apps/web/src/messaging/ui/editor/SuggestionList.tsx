import { EmojiText } from '../custom-emoji/EmojiImage'
import { EchoAvatar } from '../echo/EchoIdentity'
import type { Option } from './useSuggestions'

const LABEL = { mention: 'People to mention', channel: 'Channels to link to', emoji: 'Emoji' }

/** The people, channels or emoji offered over the message box. The box keeps the focus. */
export function SuggestionList({
  id,
  options,
  at,
  onPick,
}: {
  id: string
  options: readonly Option[]
  at: number
  onPick: (option: Option) => void
}) {
  return (
    <div
      id={id}
      role="listbox"
      aria-label={LABEL[options[0]?.kind ?? 'mention']}
      className="surface-panel absolute left-0 z-20 max-h-60 w-full max-w-sm overflow-y-auto p-1 bottom-full mb-1"
    >
      {options.map((option, i) => (
        <div
          key={option.id}
          id={`${id}-${i}`}
          role="option"
          tabIndex={-1}
          aria-selected={i === at}
          aria-disabled={option.disabled || undefined}
          className={`cursor-pointer rounded-md px-2 py-1 text-sm pointer-coarse:min-h-11 ${
            i === at ? 'bg-base-300' : ''
          }`}
          // Before the box loses focus.
          onMouseDown={e => {
            e.preventDefault()
            onPick(option)
          }}
        >
          {option.kind === 'emoji' ? (
            <>
              <span className="mr-2 text-lg">
                <EmojiText text={option.emoji} />
              </span>
              {option.label}
            </>
          ) : option.kind === 'channel' ? (
            <span className="font-medium">{option.label}</span>
          ) : (
            <>
              {option.target === 'echo' && (
                <span className="mr-1 inline-flex align-middle">
                  <EchoAvatar />
                </span>
              )}
              <span className={option.disabled ? 'text-muted' : 'font-medium'}>
                @{option.label}
              </span>
              {option.detail && <span className="block text-muted text-xs">{option.detail}</span>}
            </>
          )}
        </div>
      ))}
    </div>
  )
}
