/** The one dialog for reporting a message, an answer of Echo's or a person. It says who will see it. */
import { Modal } from '@rocketflare/kit-sdk/ui-kit'
import {
  REPORT_NOTE_MAX,
  REPORT_REASON_LABELS,
  type ReportReason,
  reasonsFor,
} from '@rocketflare/shared/reports/index'
import { useId, useState } from 'react'
import { useSendReport } from './useReports'

export type ReportSubject =
  | { kind: 'message'; channelId: string; messageId: string; echo: boolean; name: string | null }
  | { kind: 'person'; userId: string; name: string }

const TITLE = { message: 'Report message', echo: 'Report this answer' }
const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function whoSees(subject: ReportSubject) {
  const who = 'Your workspace’s owners and admins, and the people who run this Echo, will see'
  const untold = subject.name ? ` ${subject.name} is not told.` : ''
  if (subject.kind === 'person') return `${who} your note.${untold}`
  return `${who} this message and your note. They cannot see the rest of the conversation.${
    subject.echo ? '' : untold
  }`
}

/** Mounted only while open, so each report starts empty. */
export function ReportModal({ subject, onClose }: { subject: ReportSubject; onClose: () => void }) {
  const send = useSendReport()
  const group = useId()
  const [reason, setReason] = useState<ReportReason | null>(null)
  const [note, setNote] = useState('')
  const echo = subject.kind === 'message' && subject.echo
  const title =
    subject.kind === 'person' ? `Report ${subject.name}` : TITLE[echo ? 'echo' : 'message']

  const submit = () => {
    if (!reason) return
    send.mutate(
      subject.kind === 'person'
        ? { kind: 'person', userId: subject.userId, reason, note }
        : {
            kind: 'message',
            channelId: subject.channelId,
            messageId: subject.messageId,
            reason,
            note,
          }
    )
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      actions={
        send.isSuccess ? (
          <button type="button" className={BUTTON} onClick={onClose}>
            Done
          </button>
        ) : (
          <>
            <button type="button" className={BUTTON} onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className={`${BUTTON} btn-primary`}
              disabled={!reason || send.isPending}
              onClick={submit}
            >
              {send.isPending ? <span className="loading loading-spinner loading-xs" /> : 'Report'}
            </button>
          </>
        )
      }
    >
      {send.isSuccess ? (
        <p role="status">Reported. We’ll email you when it has been looked at.</p>
      ) : (
        <div className="space-y-4">
          <fieldset>
            <legend className="pb-1 font-medium">What is wrong?</legend>
            {reasonsFor(echo).map(one => (
              <label key={one} className="flex items-center gap-2 py-1 pointer-coarse:min-h-11">
                <input
                  type="radio"
                  className="radio radio-sm"
                  name={group}
                  checked={reason === one}
                  onChange={() => setReason(one)}
                />
                {REPORT_REASON_LABELS[one]}
              </label>
            ))}
          </fieldset>
          <label className="block">
            <span className="block pb-1 font-medium">Anything to add? (optional)</span>
            <textarea
              className="textarea w-full"
              rows={3}
              maxLength={REPORT_NOTE_MAX}
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </label>
          <p>{whoSees(subject)}</p>
        </div>
      )}
    </Modal>
  )
}
