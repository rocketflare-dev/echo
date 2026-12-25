import { UsersIcon } from '@heroicons/react/24/outline'
import type { Reaction } from '@rocketflare/shared/reactions/index'

const list = new Intl.ListFormat('en', { type: 'conjunction' })

export function reactedBy({ count, names }: Reaction): string {
  const rest = count - names.length
  const others = rest > 0 ? [`${rest} ${rest === 1 ? 'other' : 'others'}`] : []
  return list.format([...names, ...others])
}

export function ReactionChips({
  reactions,
  canReact,
  onToggle,
  onWho,
}: {
  reactions: Reaction[]
  canReact: boolean
  onToggle: (emoji: string, on: boolean) => void
  onWho: () => void
}) {
  if (reactions.length === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-1 pl-9">
      {reactions.map(reaction => {
        const who = reactedBy(reaction)
        return (
          <button
            key={reaction.emoji}
            type="button"
            className={`btn btn-xs gap-1 tabular-nums pointer-coarse:min-h-11 ${
              reaction.mine ? 'btn-outline btn-primary' : ''
            }`}
            aria-pressed={reaction.mine}
            aria-disabled={!canReact || undefined}
            aria-label={`${reaction.emoji} ${reaction.count}: ${who}`}
            title={who}
            onClick={() => canReact && onToggle(reaction.emoji, !reaction.mine)}
          >
            <span>{reaction.emoji}</span>
            <span>{reaction.count}</span>
          </button>
        )
      })}
      <button
        type="button"
        className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="See who reacted"
        title="See who reacted"
        onClick={onWho}
      >
        <UsersIcon aria-hidden="true" className="size-4" />
      </button>
    </div>
  )
}
