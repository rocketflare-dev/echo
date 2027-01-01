/** The buttons of a task: what Gantry says this reader may do with it now, and nothing else. */
import type { GantryQuestion, GantryStop, GantryTask } from '@rocketflare/shared/gantry/index'
import { buttonQuestion } from '@rocketflare/shared/gantry/words'
import { useRef, useState } from 'react'
import { AnswerForm, WordsForm } from './AnswerForm'
import { BUTTON, OpenIn, ROW } from './buttons'
import { StartAgain, Sure } from './Starts'
import type { Press } from './Things'

interface On {
  busy: boolean
  press: Press
}

export function TaskButtons({ task, ...on }: { task: GantryTask } & On) {
  const { stop, pullRequestUrl, state, canNote, canEnd, canStartAgain } = task
  if (stop) return <StopButtons stop={stop} task={task} {...on} />
  return (
    <>
      {canNote && <NoteButton canEnd={canEnd} {...on} />}
      {(state === 'done' || canStartAgain || (canEnd && !canNote)) && (
        <div className={ROW}>
          {state === 'done' && pullRequestUrl && (
            <OpenIn url={pullRequestUrl}>Review on GitHub</OpenIn>
          )}
          {state === 'ended' && canStartAgain && (
            <StartAgain title={task.title} cost={task.cost} {...on} />
          )}
          {canEnd && !canNote && <End {...on} />}
        </div>
      )}
    </>
  )
}

/** `stopId`: it waits with that one, and an end is an answer to it. */
function End({ stopId, ...on }: { stopId?: string } & On) {
  return (
    <Sure
      label="End the task"
      look="btn-ghost"
      title="End this task?"
      message="Gantry stops working on it. Its branch is kept, and it can be started again."
      confirm="End the task"
      kind="btn-error"
      act={
        stopId
          ? { route: 'answer', body: { stopId, answer: { decision: 'end' } } }
          : { route: 'end' }
      }
      done="Gantry is ending the task."
      {...on}
    />
  )
}

/** A form that one of the buttons opens in their place. Closed, the focus is back on that button. */
function useForm<Name extends string>() {
  const [open, setOpen] = useState<Name | null>(null)
  const last = useRef<Name>(undefined)
  return {
    open,
    close: () => setOpen(null),
    /** On the button that opens `name`. */
    opener: (name: Name) => ({
      // Back where the reader was before the form
      autoFocus: last.current === name,
      onClick: () => {
        last.current = name
        setOpen(name)
      },
    }),
  }
}

function NoteButton({ canEnd, busy, press }: { canEnd: boolean } & On) {
  const form = useForm<'note'>()
  if (form.open)
    return (
      <WordsForm
        label="A note for the agent, which reads it while it works"
        send="Send the note"
        busy={busy}
        onClose={form.close}
        onSend={text => {
          press({ route: 'note', body: { text } }, 'The note is sent.')
          form.close()
        }}
      />
    )
  return (
    <div className={ROW}>
      <button
        type="button"
        className={`${BUTTON} btn-outline`}
        disabled={busy}
        {...form.opener('note')}
      >
        Send a note…
      </button>
      {canEnd && <End busy={busy} press={press} />}
    </div>
  )
}

const ANSWERED = 'Answered. Gantry goes on.'

function StopButtons({ stop, task, busy, press }: { stop: GantryStop; task: GantryTask } & On) {
  const { id: stopId, decisions, inGantry, whyNot, questions } = stop
  const form = useForm<'answer' | 'changes'>()
  const on = { busy, press }
  if (inGantry)
    return (
      <div className={ROW}>
        <OpenIn url={task.url}>Read it in Gantry</OpenIn>
      </div>
    )
  if (!decisions.length)
    return <p className="pt-1 text-muted text-xs">{whyNot ?? 'An admin can answer this.'}</p>

  const answer = (body: object, done = ANSWERED) =>
    press({ route: 'answer', body: { stopId, answer: body } }, done)
  const say = (answers: { questionId: string; text: string }[]) =>
    answer({ decision: 'answer', answers })

  if (form.open === 'changes')
    return (
      <WordsForm
        label="What should be different?"
        send="Ask for changes"
        busy={busy}
        onClose={form.close}
        onSend={note =>
          answer({ decision: 'changes', note }, 'Sent. Gantry goes on with your note.')
        }
      />
    )
  const quick = decisions.includes('answer') ? buttonQuestion(stop) : null
  if (form.open === 'answer') {
    // What its buttons said already is not what they are after.
    const asked = quick ? [{ ...quick, options: [] }] : questions
    return <AnswerForm questions={asked} busy={busy} onClose={form.close} onSend={say} />
  }
  return (
    <div className={ROW}>
      {decisions.includes('approve') && (
        <Approve moreMoney={stop.moreMoney} stopId={stopId} {...on} />
      )}
      {decisions.includes('changes') && (
        <button
          type="button"
          className={`${BUTTON} btn-outline`}
          disabled={busy}
          {...form.opener('changes')}
        >
          Ask for changes…
        </button>
      )}
      {quick && (
        <Options
          question={quick}
          busy={busy}
          onPick={text => say([{ questionId: quick.id, text }])}
        />
      )}
      {decisions.includes('answer') && (
        <button
          type="button"
          className={`${BUTTON} ${quick ? 'btn-outline' : 'btn-primary'}`}
          disabled={busy}
          {...form.opener('answer')}
        >
          {quick ? 'Something else…' : 'Answer…'}
        </button>
      )}
      {decisions.includes('end') && <End stopId={stopId} {...on} />}
    </div>
  )
}

/** One press, but for more money: that is said, and asked again. */
function Approve({
  moreMoney,
  stopId,
  busy,
  press,
}: { moreMoney: string | null; stopId: string } & On) {
  const act = { route: 'answer', body: { stopId, answer: { decision: 'approve' } } }
  if (moreMoney)
    return (
      <Sure
        label={`Approve ${moreMoney} more`}
        look="btn-primary"
        title={`Let this task spend ${moreMoney} more?`}
        message="Gantry goes on, and asks again when that is used."
        confirm={`Approve ${moreMoney} more`}
        act={act}
        done={ANSWERED}
        busy={busy}
        press={press}
      />
    )
  return (
    <button
      type="button"
      className={`${BUTTON} btn-primary`}
      disabled={busy}
      onClick={() => press(act, 'Approved. Gantry goes on.')}
    >
      Approve
    </button>
  )
}

function Options({
  question,
  busy,
  onPick,
}: {
  question: GantryQuestion
  busy: boolean
  onPick: (option: string) => void
}) {
  return question.options.map(option => {
    const recommended = option === question.recommended
    return (
      <button
        key={option}
        type="button"
        className={`${BUTTON} ${recommended ? 'btn-primary' : 'btn-outline'}`}
        disabled={busy}
        onClick={() => onPick(option)}
      >
        {option}
        {recommended && ' (recommended)'}
      </button>
    )
  })
}
