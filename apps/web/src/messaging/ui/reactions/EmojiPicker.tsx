import { Modal, SearchInput } from '@rocketflare/kit-sdk/ui-kit'
import { emojiSchema } from '@rocketflare/shared/reactions/index'
import { type EmojiList, findEmoji } from '@rocketflare/shared/reactions/names'
import { useEffect, useState } from 'react'
import { EmojiText } from '../custom-emoji/EmojiImage'
import { matchingEmoji, PickerSection } from '../custom-emoji/PickerSection'
import { useCustomEmoji } from '../custom-emoji/useCustomEmoji'
import { WorkspaceEmojiModal } from '../custom-emoji/WorkspaceEmojiModal'
import { readyEmoji } from '../editor/schema'
import { COMMON_EMOJI } from './emoji'

export function EmojiPicker({
  title = 'Add a reaction',
  onPick,
  onClose,
  standardOnly = false,
}: {
  title?: string
  onPick: (emoji: string) => void
  onClose: () => void
  /** A status keeps to standard emoji. */
  standardOnly?: boolean
}) {
  const [q, setQ] = useState('')
  const [typed, setTyped] = useState('')
  const [error, setError] = useState<string | null>(null)
  const wanted = q.trim().toLowerCase()
  // Every emoji once its list is here; the common ones until then, and before anything is typed.
  const [every, setEvery] = useState<EmojiList>()
  useEffect(() => void readyEmoji().then(setEvery), [])
  const common = COMMON_EMOJI.filter(([, words]) => words.includes(wanted))
  const known = new Set(common.map(([emoji]) => emoji))
  const others =
    wanted && every
      ? findEmoji(every, wanted, 40)
          .filter(one => !known.has(one.emoji))
          .map(one => [one.emoji, (one.names[0] ?? '').replaceAll('_', ' ')] as const)
      : []
  const shown = [...common, ...others]
  const own = useCustomEmoji(!standardOnly).data
  const custom = standardOnly ? undefined : own
  const ownFound = custom ? matchingEmoji(custom.items, wanted).length : 0
  /** In the picker's place: one window at a time. */
  const [managing, setManaging] = useState(false)
  if (managing) return <WorkspaceEmojiModal onClose={onClose} />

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
        <PickerSection
          list={custom}
          q={wanted}
          onPick={onPick}
          onManage={() => setManaging(true)}
        />
        {shown.length === 0 ? (
          ownFound === 0 && <p className="text-muted text-sm">None by that name. Type it below.</p>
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
                  <EmojiText text={emoji} />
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
