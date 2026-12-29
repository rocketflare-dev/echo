/** Recording a decision, or changing one: the message, the reader's own words and what it replaces. */
import { Modal, showToast } from '@rocketflare/kit-sdk/ui-kit'
import { DECISION_WORDS_MAX, type Decision } from '@rocketflare/shared/decisions/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { type ReactNode, useState } from 'react'
import { MessageText } from '../mentions/MessageText'
import {
  DECISIONS_AT_ONCE,
  useChangeDecision,
  useDecisionList,
  useRecordDecision,
} from './useDecisions'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function DecisionForm({
  channelId,
  title,
  action,
  quote,
  words: before,
  replaces,
  own,
  saving,
  onSave,
  onClose,
}: {
  channelId: string
  title: string
  action: string
  quote: ReactNode
  words: string | null
  replaces: Decision['replaces']
  /** The decision being changed, which cannot replace itself. */
  own?: string
  saving: boolean
  onSave: (words: string | null, replacesId: string | null) => void
  onClose: () => void
}) {
  const [words, setWords] = useState(before ?? '')
  const [chosen, setChosen] = useState(replaces?.id ?? '')
  const list = useDecisionList(channelId, 1, DECISIONS_AT_ONCE)
  const earlier = (list.data?.items ?? [])
    .filter(one => one.id !== own)
    .map(one => ({ id: one.id, text: one.words ?? one.message.text }))
  // Echo's guess, or what it replaced already, stays on offer however old.
  if (replaces && !earlier.some(one => one.id === replaces.id)) earlier.push(replaces)

  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      actions={
        <>
          <button type="button" className={BUTTON} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className={`${BUTTON} btn-primary`}
            disabled={saving}
            onClick={() => onSave(words.trim() || null, chosen || null)}
          >
            {action}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <blockquote className="surface-inset max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-lg p-3 text-sm">
          {quote}
        </blockquote>
        <label className="block">
          <span className="block pb-1 font-medium">In your own words (optional)</span>
          <textarea
            className="textarea w-full"
            rows={2}
            maxLength={DECISION_WORDS_MAX}
            value={words}
            onChange={e => setWords(e.target.value)}
          />
        </label>
        <label className="block">
          <span className="block pb-1 font-medium">Takes the place of</span>
          <select
            className="select w-full pointer-coarse:min-h-11"
            value={chosen}
            onChange={e => setChosen(e.target.value)}
          >
            <option value="">None</option>
            {earlier.map(one => (
              <option key={one.id} value={one.id}>
                {one.text.length > 80 ? `${one.text.slice(0, 80)}…` : one.text}
              </option>
            ))}
          </select>
        </label>
        <p className="text-muted text-sm">Everyone who can read this channel sees its decisions.</p>
      </div>
    </Modal>
  )
}

export function RecordDialog({
  channelId,
  message,
  guess,
  onClose,
  onShowAll,
}: {
  channelId: string
  message: Message
  /** The earlier decision Echo thinks this one replaces. */
  guess: Decision['replaces']
  onClose: () => void
  onShowAll?: () => void
}) {
  const record = useRecordDecision(channelId)
  // As it was when the dialog opened: recording takes the suggestion away.
  const [replaces] = useState(guess)
  return (
    <DecisionForm
      channelId={channelId}
      title="Record as a decision"
      action="Record"
      quote={<MessageText body={message.body} mentions={message.mentions} />}
      words={null}
      replaces={replaces}
      saving={record.isPending}
      onClose={onClose}
      onSave={(words, replacesId) =>
        record.mutate(
          { messageId: message.id, words, replacesId },
          {
            onSuccess: () => {
              onClose()
              // The list it went to is not on screen.
              showToast('Recorded as a decision', 'success', {
                action: onShowAll && { label: 'See decisions', onClick: onShowAll },
              })
            },
          }
        )
      }
    />
  )
}

export function ChangeDialog({ decision, onClose }: { decision: Decision; onClose: () => void }) {
  const change = useChangeDecision(decision.channelId)
  return (
    <DecisionForm
      channelId={decision.channelId}
      title="Change decision"
      action="Save"
      quote={decision.message.text}
      words={decision.words}
      replaces={decision.replaces}
      own={decision.id}
      saving={change.isPending}
      onClose={onClose}
      onSave={(words, replacesId) =>
        change.mutate({ id: decision.id, words, replacesId }, { onSuccess: onClose })
      }
    />
  )
}
