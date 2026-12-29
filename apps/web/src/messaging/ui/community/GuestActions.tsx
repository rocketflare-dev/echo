/** Beside a guest of a community channel: whether they may send files, and taking them out. */
import { PaperClipIcon, UserMinusIcon } from '@heroicons/react/24/outline'

const ICON = 'btn btn-square btn-sm shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11'

export function GuestActions({
  name,
  allowed,
  busy,
  onFiles,
  onRemove,
}: {
  name: string
  /** `undefined` until it is known: the files button waits. */
  allowed: boolean | undefined
  busy: boolean
  onFiles: (allowed: boolean) => void
  onRemove: () => void
}) {
  const files = allowed ? `Stop files for ${name}` : `Allow files for ${name}`
  return (
    <>
      <button
        type="button"
        // Filled while they may, and the row says so in words.
        className={`${ICON} ${allowed ? 'btn-neutral' : 'btn-ghost'}`}
        aria-label={files}
        title={allowed ? 'Stop files' : 'Allow files'}
        disabled={allowed === undefined || busy}
        onClick={() => onFiles(!allowed)}
      >
        <PaperClipIcon aria-hidden="true" className="h-4 w-4" />
      </button>
      <button
        type="button"
        className={`${ICON} btn-ghost`}
        aria-label={`Remove ${name}`}
        title="Remove"
        onClick={onRemove}
      >
        <UserMinusIcon aria-hidden="true" className="h-4 w-4" />
      </button>
    </>
  )
}
