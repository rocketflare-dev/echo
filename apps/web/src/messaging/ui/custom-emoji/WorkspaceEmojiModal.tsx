/** The window "Workspace emoji", opened from the emoji picker. */
import { Modal } from '@rocketflare/kit-sdk/ui-kit'
import { useState } from 'react'
import { WorkspaceEmoji } from './WorkspaceEmoji'

export function WorkspaceEmojiModal({ onClose }: { onClose: () => void }) {
  const [busy, setBusy] = useState(false)
  return (
    <Modal open onClose={onClose} dismissable={!busy} title="Workspace emoji" className="max-w-2xl">
      <WorkspaceEmoji parts={['upload', 'slack', 'here']} onBusy={setBusy} />
    </Modal>
  )
}
