import { FaceSmileIcon } from '@heroicons/react/24/outline'
import { Modal, SettingToggle } from '@rocketflare/kit-sdk/ui-kit'
import { type OwnPresence, STATUS_EMOJI, STATUS_TEXT_MAX } from '@rocketflare/shared/presence/index'
import { useId, useState } from 'react'
import { EmojiPicker } from '../reactions/EmojiPicker'
import { ENDS, type Ends, endOf, localValue, SUGGESTED } from './ends'
import { useSetHidden, useSetStatus } from './usePresence'

/** The reader's own status, and whether they appear offline. */
export function StatusModal({ mine, onClose }: { mine: OwnPresence; onClose: () => void }) {
  const held = mine.status
  const [emoji, setEmoji] = useState(held?.emoji ?? null)
  const [text, setText] = useState(held?.text ?? '')
  const [ends, setEnds] = useState<Ends>(held?.until ? 'at' : 'never')
  const [at, setAt] = useState(held?.until ? localValue(held.until) : '')
  const [problem, setProblem] = useState<string | null>(null)
  const [picking, setPicking] = useState(false)
  const save = useSetStatus()
  const hide = useSetHidden()
  const id = useId()

  // One dialog at a time: what is written waits here.
  if (picking)
    return (
      <EmojiPicker
        title="Choose an emoji"
        standardOnly
        onPick={chosen => {
          setEmoji(chosen)
          setPicking(false)
        }}
        onClose={() => setPicking(false)}
      />
    )

  const submit = () => {
    const words = text.trim()
    if (!emoji && !words) {
      if (held) return save.mutate({ status: null }, { onSuccess: onClose })
      return setProblem('Write a status or choose an emoji')
    }
    const until = endOf(ends, at)
    if (until === undefined || (until && until <= new Date()))
      return setProblem('Choose a time that is still to come')
    save.mutate({ status: { emoji, text: words, until } }, { onSuccess: onClose })
  }
  const failed = problem ?? save.error?.message ?? hide.error?.message

  return (
    <Modal open onClose={onClose} title="Your status" initialFocus={`${id}-text`}>
      <form
        className="space-y-4"
        onSubmit={e => {
          e.preventDefault()
          submit()
        }}
      >
        <div>
          <label htmlFor={`${id}-text`} className="font-medium text-sm">
            What are you doing?
          </label>
          <div className="mt-1 flex items-center gap-2">
            <button
              type="button"
              className="btn btn-square shrink-0 text-lg"
              aria-label={emoji ? `Emoji: ${emoji}. Change it` : 'Choose an emoji'}
              onClick={() => setPicking(true)}
            >
              {emoji ??
                (text.trim() ? (
                  STATUS_EMOJI
                ) : (
                  <FaceSmileIcon aria-hidden="true" className="size-5" />
                ))}
            </button>
            <input
              id={`${id}-text`}
              className="input min-w-0 flex-1"
              maxLength={STATUS_TEXT_MAX}
              value={text}
              onChange={e => {
                setText(e.target.value)
                setProblem(null)
              }}
            />
          </div>
        </div>

        {!emoji && !text && (
          <ul aria-label="Suggestions" className="space-y-0.5">
            {SUGGESTED.map(one => (
              <li key={one.text}>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm w-full justify-start gap-2 font-normal pointer-coarse:min-h-11"
                  onClick={() => {
                    setEmoji(one.emoji)
                    setText(one.text)
                    setEnds(one.ends)
                    setProblem(null)
                  }}
                >
                  <span aria-hidden="true">{one.emoji}</span>
                  {one.text}
                  <span className="text-muted">{ENDS.find(([key]) => key === one.ends)?.[1]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <div>
          <label htmlFor={`${id}-ends`} className="font-medium text-sm">
            Clear after
          </label>
          <div className="mt-1 flex flex-wrap gap-2">
            <select
              id={`${id}-ends`}
              className="select min-w-0 flex-1"
              value={ends}
              onChange={e => {
                setEnds(e.target.value as Ends)
                setProblem(null)
              }}
            >
              {ENDS.map(([key, words]) => (
                <option key={key} value={key}>
                  {words}
                </option>
              ))}
            </select>
            {ends === 'at' && (
              <input
                type="datetime-local"
                className="input min-w-0 flex-1"
                aria-label="Date and time"
                value={at}
                onChange={e => {
                  setAt(e.target.value)
                  setProblem(null)
                }}
              />
            )}
          </div>
        </div>

        {failed && (
          <p role="alert" className="text-error text-sm">
            {failed}
          </p>
        )}
        <div className="flex justify-end gap-2">
          {held && (
            <button
              type="button"
              className="btn btn-ghost mr-auto"
              disabled={save.isPending}
              onClick={() => save.mutate({ status: null }, { onSuccess: onClose })}
            >
              Clear status
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={save.isPending}>
            Save
          </button>
        </div>
      </form>
      <div className="mt-4 border-[color:var(--border-subtle)] border-t pt-2">
        <SettingToggle
          id={`${id}-hidden`}
          label="Appear offline"
          description="Others see you as away, whatever you do in Echo. It changes at once."
          checked={mine.hidden}
          disabled={hide.isPending}
          onChange={hidden => hide.mutate({ hidden })}
        />
      </div>
    </Modal>
  )
}
