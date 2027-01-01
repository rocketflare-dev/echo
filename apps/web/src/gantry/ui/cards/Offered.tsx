/** What this reader may do with it now, as buttons (`offerOf`), and the form that one of them opens in their place. */
import { ConfirmModal } from '@rocketflare/kit-sdk/ui-kit'
import type { GantryThing } from '@rocketflare/shared/gantry/index'
import { type GantryForm, type GantryPress, offerOf } from '@rocketflare/shared/gantry/offer'
import { useRef, useState } from 'react'
import { AnswerForm, WordsForm } from './AnswerForm'
import { BUTTON, OpenIn, ROW } from './buttons'
import type { Press } from './Things'

interface On {
  busy: boolean
  press: Press
}

const LOOK = { main: 'btn-primary', plain: 'btn-outline', quiet: 'btn-ghost' } as const

export function Offered({ thing, ...on }: { thing: GantryThing } & On) {
  const { link, says, buttons } = offerOf(thing)
  const [form, setForm] = useState<GantryForm | null>(null)
  const last = useRef<string>(undefined)
  const opener = (form: GantryForm) => ({
    // Back where the reader was before the form
    autoFocus: last.current === form.kind,
    onClick: () => {
      last.current = form.kind
      setForm(form)
    },
  })
  if (form) return <Form form={form} onClose={() => setForm(null)} {...on} />
  if (says) return <p className="pt-1 text-muted text-xs">{says}</p>
  if (!link && !buttons.length) return null
  return (
    <div className={ROW}>
      {link && <OpenIn url={link.url}>{link.label}</OpenIn>}
      {buttons.map((button, i) =>
        'form' in button ? (
          <button
            key={button.form.kind}
            type="button"
            className={`${BUTTON} ${LOOK[button.look]}`}
            disabled={on.busy}
            {...opener(button.form)}
          >
            {button.label}
          </button>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: two options may read the same, and they never move
          <PressButton key={i} button={button} {...on} />
        )
      )}
    </div>
  )
}

/** Does it, or asks first. */
function PressButton({
  button: { label, look, act, done, sure },
  busy,
  press,
}: { button: GantryPress } & On) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button
        type="button"
        className={`${BUTTON} ${LOOK[look]}`}
        disabled={busy}
        onClick={() => (sure ? setAsking(true) : press(act, done))}
      >
        {label}
      </button>
      {sure && (
        <ConfirmModal
          isOpen={asking}
          title={sure.title}
          message={sure.message}
          confirmText={sure.confirm}
          confirmButtonClass={sure.ends ? 'btn-error' : undefined}
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false)
            press(act, done)
          }}
        />
      )}
    </>
  )
}

function Form({ form, busy, press, onClose }: { form: GantryForm; onClose: () => void } & On) {
  const { send, done } = form
  if (form.kind === 'answers')
    return (
      <AnswerForm
        questions={form.questions}
        send={send}
        busy={busy}
        onClose={onClose}
        onSend={answers => press(form.act(answers), done)}
      />
    )
  return (
    <WordsForm
      label={form.label}
      send={send}
      busy={busy}
      onClose={onClose}
      onSend={words => {
        press(form.act(words), done)
        // After an answer Gantry goes on, and the form goes with its question.
        if (form.kind === 'note') onClose()
      }}
    />
  )
}
