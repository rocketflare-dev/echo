import { IdentificationIcon } from '@heroicons/react/24/outline'

const WHO = 'People from outside the workspace read this channel'
const LOOK =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-warning bg-warning px-1.5 py-0.5 font-medium text-warning-content text-xs'

/**
 * Beside a channel's name while anybody from outside is in it, to everyone who reads it, a guest too. It keeps its words at
 * every width: where both do not fit, the name is cut short, or in a narrow column the label goes below it. `onOpen` shows who they are; a guest is not offered the list.
 */
export function GuestsPresent({ count, onOpen }: { count: number; onOpen?: () => void }) {
  const inside = (
    <>
      <IdentificationIcon aria-hidden="true" className="h-4 w-4" />
      {count === 1 ? '1 guest' : `${count} guests`}
      <span className="sr-only">. {WHO}</span>
    </>
  )
  if (!onOpen)
    return (
      <span className={LOOK} title={WHO}>
        {inside}
      </span>
    )
  return (
    <button
      type="button"
      className={`${LOOK} cursor-pointer pointer-coarse:min-h-11`}
      title={WHO}
      onClick={onOpen}
    >
      {inside}
    </button>
  )
}
