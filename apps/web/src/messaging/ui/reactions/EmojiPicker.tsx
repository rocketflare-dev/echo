import { Modal, SearchInput } from '@rocketflare/kit-sdk/ui-kit'
import { emojiSchema } from '@rocketflare/shared/reactions/index'
import { useState } from 'react'
import { COMMON_EMOJI } from './emoji'

export function EmojiPicker({
  title = 'Add a reaction',
  onPick,
  onClose,
}: {
  title?: string
  onPick: (emoji: string) => void
  onClose: () => void
}) {
  const [q, setQ] = useState('')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const wanted = q.trim().toLowerCase()
  const shown = COMMON_EMOJI.filter(([, words]) => words.includes(wanted))

  return (
    <Modal open onClose={onClose} title={title} className="max-w-sm">
      <div className="space-y-3">
        <SearchInput
          value={q}
          onChange={setQ}
          debounceMs={0}
          size="sm"
          placeholder="Search by name…"
          aria-label="Search emoji"
        />
        {shown.length === 0 ? (
          <p className="text-muted text-sm">None by that name. Type it below.</p>
        ) : (
          <ul aria-label="Emoji" className="flex max-h-48 flex-wrap overflow-y-auto">
            {shown.map(([emoji, words]) => (
              <li key={emoji}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-square text-lg pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                  aria-label={words}
                  title={words}
                  onClick={() => onPick(emoji)}
                >
                  {emoji}
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="flex items-center gap-2"
          onSubmit={e => {
            e.preventDefault()
            const parsed = emojiSchema.safeParse(typed.trim())
            if (parsed.success) onPick(parsed.data)
            else setError('Use one emoji')
          }}
        >
          <input
            className="input input-sm min-w-0 flex-1 pointer-coarse:min-h-11"
            aria-label="Any emoji"
            aria-invalid={error !== null}
            placeholder="Or type any emoji"
            value={typed}
            onChange={e => {
              setTyped(e.target.value)
              setError(null)
            }}
          />
          <button type="submit" className="btn btn-sm pointer-coarse:min-h-11">
            Add
          </button>
        </form>
        {error && (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
