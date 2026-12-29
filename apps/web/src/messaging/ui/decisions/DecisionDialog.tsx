/** Recording a decision, or changing one: the message, the reader's own words and what it replaces. */
import { Modal, showToast } from '@rocketflare/kit-sdk/ui-kit'
import {
  type ChangeDecision,
  DECISION_WORDS_MAX,
  type Decision,
} from '@rocketflare/shared/decisions/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { type ReactNode, useId, useState } from 'react'
import { EmojiText } from '../custom-emoji/EmojiImage'
import { MessageText } from '../mentions/MessageText'
import {
  DECISIONS_AT_ONCE,
  useChangeDecision,
  useDecisionList,
  useRecordDecision,
} from './useDecisions'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

type Saved = Required<ChangeDecision>

function DecisionForm({
  channelId,
  title,
  action,
  quote,
  words: before,
  replaces,
  lastDay: dayBefore,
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
  lastDay: string | null
  /** The decision being changed, which cannot replace itself. */
  own?: string
  saving: boolean
  onSave: (saved: Saved) => void
  onClose: () => void
}) {
  const [words, setWords] = useState(before ?? '')
  const [chosen, setChosen] = useState(replaces?.id ?? '')
  const [lastDay, setLastDay] = useState(dayBefore ?? '')
  const dayHint = useId()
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
            onClick={() =>
              onSave({
                words: words.trim() || null,
                replacesId: chosen || null,
                lastDay: lastDay || null,
              })
            }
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
        <label className="block">
          <span className="block pb-1 font-medium">Holds until (optional)</span>
          <input
            type="date"
            className="input w-full pointer-coarse:min-h-11"
            aria-describedby={dayHint}
            value={lastDay}
            onChange={e => setLastDay(e.target.value)}
          />
          <span id={dayHint} className="text-muted block pt-1 text-sm">
            For a plan that is over after a day. Leave it empty for a decision that stands.
          </span>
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
  lastDay: dayGuess,
  onClose,
  onShowAll,
}: {
  channelId: string
  message: Message
  /** The earlier decision Echo thinks this one replaces. */
  guess: Decision['replaces']
  /** The day after which Echo thinks it is over. */
  lastDay: string | null
  onClose: () => void
  onShowAll?: () => void
}) {
  const record = useRecordDecision(channelId)
  // As it was when the dialog opened: recording takes the suggestion away.
  const [replaces] = useState(guess)
  const [lastDay] = useState(dayGuess)
  return (
    <DecisionForm
      channelId={channelId}
      title="Record as a decision"
      action="Record"
      quote={<MessageText body={message.body} mentions={message.mentions} />}
      words={null}
      replaces={replaces}
      lastDay={lastDay}
      saving={record.isPending}
      onClose={onClose}
      onSave={saved =>
        record.mutate(
          { messageId: message.id, ...saved },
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
      quote={<EmojiText text={decision.message.text} />}
      words={decision.words}
      replaces={decision.replaces}
      lastDay={decision.lastDay}
      own={decision.id}
      saving={change.isPending}
      onClose={onClose}
      onSave={saved => change.mutate({ id: decision.id, ...saved }, { onSuccess: onClose })}
    />
  )
}
