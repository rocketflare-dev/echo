/** What is there, and for who may add, Upload and From Slack. The window and Settings both show it. */
import { useState } from 'react'
import { ManagePart } from './ManagePart'
import { SlackPart } from './SlackPart'
import { UploadPart } from './UploadPart'
import { useCustomEmoji } from './useCustomEmoji'

const LABELS = { here: 'In this workspace', upload: 'Upload', slack: 'From Slack' } as const
type Part = keyof typeof LABELS

export function WorkspaceEmoji({
  parts,
  onBusy,
}: {
  /** In the order shown; the first is open. */
  parts: readonly [Part, ...Part[]]
  onBusy?: (busy: boolean) => void
}) {
  const canAdd = useCustomEmoji().data?.canAdd ?? false
  const [part, setPart] = useState<Part>(parts[0])
  const [busy, setBusy] = useState(false)
  const shown = canAdd ? part : 'here'
  const hold = (now: boolean) => {
    setBusy(now)
    onBusy?.(now)
  }
  return (
    <>
      {canAdd && (
        <div className="flex flex-wrap gap-1 pb-3">
          {parts.map(id => (
            <button
              key={id}
              type="button"
              className={`btn btn-sm pointer-coarse:min-h-11 ${shown === id ? 'btn-active' : 'btn-ghost'}`}
              aria-pressed={shown === id}
              disabled={busy}
              onClick={() => setPart(id)}
            >
              {LABELS[id]}
            </button>
          ))}
        </div>
      )}
      {/* Hidden, not taken away: a pile or a list from Slack is still there on the way back. */}
      {canAdd && (
        <>
          <div hidden={shown !== 'upload'}>
            <UploadPart onBusy={hold} />
          </div>
          <div hidden={shown !== 'slack'}>
            <SlackPart onBusy={hold} />
          </div>
        </>
      )}
      {shown === 'here' && <ManagePart />}
    </>
  )
}
