import { emojiToken } from '@rocketflare/shared/custom-emoji/index'
import { EmojiImage } from './EmojiImage'
import type { useCustomEmoji } from './useCustomEmoji'

const MOST = 40

/** Those whose name starts with the words first, then those that hold them. */
export function matchingEmoji<T extends { name: string }>(items: readonly T[], words: string) {
  const wanted = words.trim().toLowerCase().replaceAll(':', '').replaceAll(' ', '-')
  return items
    .filter(one => one.name.includes(wanted))
    .sort((a, b) => Number(b.name.startsWith(wanted)) - Number(a.name.startsWith(wanted)))
}

/** The workspace's own, in the emoji picker. */
export function PickerSection({
  list,
  q,
  onPick,
  onManage,
}: {
  list: ReturnType<typeof useCustomEmoji>['data']
  q: string
  onPick: (emoji: string) => void
  onManage: () => void
}) {
  if (!list) return null
  const found = matchingEmoji(list.items, q)
  if (!found.length && !list.canAdd) return null
  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-medium">Workspace</h4>
        {list.canAdd && (
          <button type="button" className="btn btn-sm pointer-coarse:min-h-11" onClick={onManage}>
            Add emoji
          </button>
        )}
      </div>
      {found.length > 0 && (
        <ul aria-label="Workspace emoji" className="flex max-h-32 flex-wrap overflow-y-auto">
          {found.slice(0, MOST).map(one => (
            <li key={one.id}>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-square text-lg pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                aria-label={one.name}
                title={emojiToken(one.name)}
                onClick={() => onPick(emojiToken(one.name))}
              >
                <EmojiImage id={one.id} name={one.name} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {found.length > MOST && (
        <p className="text-muted text-xs">Search by name to find the rest.</p>
      )}
    </div>
  )
}
