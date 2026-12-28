import { Modal } from '@rocketflare/kit-sdk/ui-kit'
import { linkAddress, mayName } from '@rocketflare/shared/messages/links'
import type { Editor } from '@tiptap/react'
import { useId, useState } from 'react'
import { LINK, linkTarget } from './link'

/** Asks where the selected words lead; with none selected, for the words too. */
export function LinkModal({ editor, onClose }: { editor: Editor; onClose: () => void }) {
  const [target] = useState(() => linkTarget(editor))
  const [words, setWords] = useState('')
  const [typed, setTyped] = useState(target.href)
  const [problem, setProblem] = useState<string | null>(null)
  const id = useId()
  const isNew = target.from === target.to
  const range = { from: target.from, to: target.to }

  const done = () => {
    onClose()
    // A frame later: the dialog hands the focus back as it closes.
    requestAnimationFrame(() => editor.isDestroyed || editor.view.focus())
  }

  const save = () => {
    const href = linkAddress(typed)
    if (!href) return setProblem('Write a web address, such as example.com')
    const said = isNew ? words.trim() || href : target.words
    if (!mayName(said, href))
      return setProblem('The words are a web address themselves, and lead somewhere else')
    const mark = { type: LINK, attrs: { href } }
    if (isNew)
      editor.commands.insertContentAt(target.from, { type: 'text', text: said, marks: [mark] })
    else
      editor
        .chain()
        .setTextSelection(range)
        .setMark(LINK, { href })
        .setTextSelection(target.to)
        .run()
    done()
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={target.href ? 'Change link' : 'Add a link'}
      initialFocus={`${id}-${isNew ? 'words' : 'address'}`}
    >
      <form
        className="space-y-4"
        onSubmit={e => {
          e.preventDefault()
          save()
        }}
      >
        {isNew ? (
          <div>
            <label htmlFor={`${id}-words`} className="font-medium text-sm">
              Words
            </label>
            <input
              id={`${id}-words`}
              className="input mt-1 w-full"
              value={words}
              onChange={e => setWords(e.target.value)}
            />
          </div>
        ) : (
          <p className="truncate text-muted text-sm">{target.words}</p>
        )}
        <div>
          <label htmlFor={`${id}-address`} className="font-medium text-sm">
            Address
          </label>
          <input
            id={`${id}-address`}
            className="input mt-1 w-full"
            inputMode="url"
            autoCapitalize="none"
            placeholder="https://"
            value={typed}
            aria-invalid={problem !== null}
            aria-describedby={problem ? `${id}-problem` : undefined}
            onChange={e => {
              setTyped(e.target.value)
              setProblem(null)
            }}
          />
          {problem && (
            <p id={`${id}-problem`} role="alert" className="pt-1 text-error text-xs">
              {problem}
            </p>
          )}
        </div>
        <div className="flex justify-end gap-2">
          {target.href && (
            <button
              type="button"
              className="btn btn-ghost mr-auto"
              onClick={() => {
                editor
                  .chain()
                  .setTextSelection(range)
                  .unsetMark(LINK)
                  .setTextSelection(target.to)
                  .run()
                done()
              }}
            >
              Remove link
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary">
            Save
          </button>
        </div>
      </form>
    </Modal>
  )
}
