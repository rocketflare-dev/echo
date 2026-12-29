/** After a message that was recorded as a decision: opens it in the channel's list. */
import { CheckBadgeIcon } from '@heroicons/react/24/outline'
import type { DecisionMark } from '@rocketflare/shared/decisions/index'

export function DecisionChip({
  mark,
  onOpen,
}: {
  mark: DecisionMark
  onOpen: (id: string) => void
}) {
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1 rounded px-1.5 ml-1 align-middle font-medium text-xs leading-5 whitespace-nowrap hover:underline pointer-coarse:min-h-8 ${mark.holds ? 'mention' : 'bg-base-200 text-muted'}`}
      title="See the decision"
      onClick={() => onOpen(mark.id)}
    >
      <CheckBadgeIcon aria-hidden="true" className="size-3.5" />
      {mark.holds ? 'Decision' : 'Past decision'}
    </button>
  )
}
