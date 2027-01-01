/** Answers in the reader's own words, in the place of the buttons. `Esc` closes either form. */
import { FieldError } from '@rocketflare/kit-sdk/ui-kit'
import { GANTRY_WORDS_MAX, type GantryQuestion } from '@rocketflare/shared/gantry/index'
import { plainWords } from '@rocketflare/shared/gantry/words'
import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { BUTTON, ROW } from './buttons'

const FIELD = 'textarea textarea-sm field-sizing-content min-h-0 w-full max-w-[95ch]'

function Form({
  send,
  busy,
  onSubmit,
  onClose,
  children,
}: {
  send: string
  busy: boolean
  /** Whether it was sent; if not, the first field with an error takes the focus. */
  onSubmit: () => boolean
  onClose: () => void
  children: ReactNode
}) {
  const form = useRef<HTMLFormElement>(null)
  const [refused, setRefused] = useState(0)
  useEffect(() => {
    form.current?.querySelector<HTMLElement>('input, textarea')?.focus({ preventScroll: true })
    form.current?.scrollIntoView?.({ block: 'nearest' })
  }, [])
  useEffect(() => {
    if (refused) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [refused])
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!onSubmit()) setRefused(times => times + 1)
  }
  return (
    <form
      ref={form}
      noValidate
      className="space-y-3 pt-2"
      onSubmit={submit}
      onKeyDown={event => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        // Not the thread or the panel it is in.
        event.preventDefault()
        event.stopPropagation()
        onClose()
      }}
    >
      {children}
      <div className={ROW}>
        <button type="submit" className={`${BUTTON} btn-primary`} disabled={busy}>
          {send}
        </button>
        <button type="button" className={`${BUTTON} btn-ghost`} disabled={busy} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  )
}

export function WordsForm({
  label,
  onSend,
  ...form
}: {
  label: string
  send: string
  busy: boolean
  onSend: (words: string) => void
  onClose: () => void
}) {
  const id = useId()
  const [words, setWords] = useState('')
  const [checked, setChecked] = useState(false)
  const missing = checked && !words.trim()
  const submit = () => {
    setChecked(true)
    if (!words.trim()) return false
    onSend(words.trim())
    return true
  }
  return (
    <Form {...form} onSubmit={submit}>
      <div>
        <label htmlFor={id} className="mb-1 block font-medium">
          {label}
        </label>
        <textarea
          id={id}
          rows={2}
          className={FIELD}
          maxLength={GANTRY_WORDS_MAX}
          value={words}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? `${id}-error` : undefined}
          onChange={event => setWords(event.target.value)}
        />
        <FieldError id={`${id}-error`} message={missing ? 'Write something first' : null} />
      </div>
    </Form>
  )
}

const OWN = 'own'
/** `option` is a suggested answer's place, or `own` for the reader's words. */
interface Given {
  option?: number | typeof OWN
  own: string
}
const NOTHING: Given = { own: '' }

const textOf = ({ options }: GantryQuestion, { option, own }: Given) =>
  (typeof option === 'number' ? options[option] : own)?.trim() ?? ''

/** All the questions of one stop: Gantry takes an answer to each, or none. */
export function AnswerForm({
  questions,
  onSend,
  ...form
}: {
  questions: readonly GantryQuestion[]
  busy: boolean
  onSend: (answers: { questionId: string; text: string }[]) => void
  onClose: () => void
}) {
  const [given, setGiven] = useState<Record<string, Given>>({})
  const [checked, setChecked] = useState(false)
  const answers = questions.map(question => ({
    questionId: question.id,
    text: textOf(question, given[question.id] ?? NOTHING),
  }))
  const submit = () => {
    setChecked(true)
    if (answers.some(answer => !answer.text)) return false
    onSend(answers)
    return true
  }
  return (
    <Form
      send={questions.length > 1 ? 'Send the answers' : 'Send the answer'}
      {...form}
      onSubmit={submit}
    >
      {questions.map((question, i) => (
        <Question
          key={question.id}
          question={question}
          given={given[question.id] ?? NOTHING}
          missing={checked && !answers[i]?.text}
          onChange={next => setGiven(now => ({ ...now, [question.id]: next }))}
        />
      ))}
    </Form>
  )
}

function Question({
  question: { text: asked, options, recommended, reason },
  given,
  missing,
  onChange,
}: {
  question: GantryQuestion
  given: Given
  missing: boolean
  onChange: (given: Given) => void
}) {
  const id = useId()
  const text = plainWords(asked)
  const invalid = {
    'aria-invalid': missing || undefined,
    'aria-describedby': missing ? `${id}-error` : undefined,
  }
  return (
    <fieldset>
      <legend className="mb-1 max-w-[95ch] whitespace-pre-wrap break-words font-medium">
        {text}
      </legend>
      {options.map((option, place) => (
        <label
          // biome-ignore lint/suspicious/noArrayIndexKey: the options never move, and two may read the same
          key={place}
          className="flex items-start gap-2 py-1 pointer-coarse:min-h-11 pointer-coarse:items-center"
        >
          <input
            type="radio"
            name={id}
            className="radio radio-sm mt-0.5"
            checked={given.option === place}
            {...(place === 0 && invalid)}
            onChange={() => onChange({ ...given, option: place })}
          />
          <span className="min-w-0 break-words">
            {option}
            {option === recommended && ' (recommended)'}
            {option === recommended && reason && (
              <span className="block text-muted text-xs">{reason}</span>
            )}
          </span>
        </label>
      ))}
      <textarea
        rows={options.length ? 1 : 3}
        className={FIELD}
        placeholder={options.length ? 'Or in your own words' : undefined}
        aria-label={`Your own answer to: ${text}`}
        maxLength={GANTRY_WORDS_MAX}
        value={given.own}
        {...(!options.length && invalid)}
        onChange={({ target: { value } }) =>
          onChange({ option: value.trim() ? OWN : undefined, own: value })
        }
      />
      <FieldError
        id={`${id}-error`}
        message={missing ? 'Choose an answer, or write your own' : null}
      />
    </fieldset>
  )
}
