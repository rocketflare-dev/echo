import { formatDate } from '@rocketflare/kit-sdk/ui-kit'

/** Names the day the messages under it were written. */
export function DayLine({ at }: { at: Date }) {
  return (
    <li data-day-line className="divider my-1 px-3 font-medium text-muted text-xs">
      {formatDate(at)}
    </li>
  )
}
