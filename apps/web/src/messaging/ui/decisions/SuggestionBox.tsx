/** Under a message Echo noticed. Nothing in it was written by a model. */
import type { Decision } from '@rocketflare/shared/decisions/index'
import { dayInWords } from './last-day'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11'

export function SuggestionBox({
  decision,
  onRecord,
  onNo,
}: {
  decision: Decision
  onRecord: () => void
  onNo: (decision: Decision) => void
}) {
  return (
    <fieldset
      aria-label="Suggested decision, seen by the people in this channel"
      className="surface-inset my-1 ml-9 flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-lg p-3 text-sm"
    >
      <p className="font-semibold">
        Looks like a decision{decision.lastDay && `, until ${dayInWords(decision.lastDay)}`}.
      </p>
      <div className="flex gap-1">
        <button type="button" className={`${BUTTON} btn-primary`} onClick={onRecord}>
          Record it
        </button>
        <button
          type="button"
          className={`${BUTTON} btn-ghost`}
          onClick={e => {
            // The box goes: the focus stays on its message.
            e.currentTarget.closest('li')?.focus()
            onNo(decision)
          }}
        >
          No
        </button>
      </div>
    </fieldset>
  )
}
