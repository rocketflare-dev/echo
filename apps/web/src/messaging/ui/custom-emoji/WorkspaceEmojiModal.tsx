/** The window "Workspace emoji": what is there, and for who may add, Upload and From Slack. */
import { Modal } from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { ManagePart } from './ManagePart'
import { SlackPart } from './SlackPart'
import { UploadPart } from './UploadPart'
import { useCustomEmoji } from './useCustomEmoji'

const PARTS = [
  ['upload', 'Upload'],
  ['slack', 'From Slack'],
  ['here', 'In this workspace'],
] as const

export function WorkspaceEmojiModal({ onClose }: { onClose: () => void }) {
  const canAdd = useCustomEmoji().data?.canAdd ?? false
  const [part, setPart] = useState<(typeof PARTS)[number][0]>('upload')
  const [busy, setBusy] = useState(false)
  const shown = canAdd ? part : 'here'
  return (
    <Modal open onClose={onClose} dismissable={!busy} title="Workspace emoji" className="max-w-2xl">
      {canAdd && (
        <div className="flex flex-wrap gap-1 pb-3">
          {PARTS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`btn btn-sm pointer-coarse:min-h-11 ${shown === id ? 'btn-active' : 'btn-ghost'}`}
              aria-pressed={shown === id}
              disabled={busy}
              onClick={() => setPart(id)}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {/* Hidden, not taken away: a pile or a list from Slack is still there on the way back. */}
      {canAdd && (
        <>
          <div hidden={shown !== 'upload'}>
            <UploadPart onBusy={setBusy} />
          </div>
          <div hidden={shown !== 'slack'}>
            <SlackPart onBusy={setBusy} />
          </div>
        </>
      )}
      {shown === 'here' && <ManagePart />}
    </Modal>
  )
}
