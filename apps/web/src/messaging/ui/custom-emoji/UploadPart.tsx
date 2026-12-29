import { XMarkIcon } from '@heroicons/react/24/outline'
import { PaginationControls } from '@rocketflare/kit-sdk/ui-kit'
import { useId, useRef, useState } from 'react'
import { pageOf } from './paged'
import type { Picked } from './pile'
import { useUploadPile } from './useUploadPile'

const PAGE = 60
const ACCEPT = 'image/png,image/gif,image/jpeg,image/webp,.zip'

function Row({
  one,
  why,
  disabled,
  onName,
  onLeave,
}: {
  one: Picked
  why: string | undefined
  disabled: boolean
  onName: (name: string) => void
  onLeave: () => void
}) {
  const whyId = useId()
  return (
    <li className="flex items-start gap-2">
      <span className="flex size-10 shrink-0 items-center justify-center pointer-coarse:size-11">
        {one.data && (
          <img
            src={`data:${one.type};base64,${one.data}`}
            alt=""
            className="size-8 object-contain"
          />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <input
          className="input input-sm w-full pointer-coarse:min-h-11"
          aria-label={`Name for ${one.file}`}
          aria-invalid={why !== undefined}
          aria-describedby={why ? whyId : undefined}
          value={one.name}
          disabled={disabled}
          onChange={e => onName(e.target.value)}
        />
        {why && (
          <p id={whyId} className="pt-0.5 text-error text-xs">
            {why}
          </p>
        )}
      </div>
      <button
        type="button"
        className="btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label={`Leave out ${one.file}`}
        title="Leave out"
        disabled={disabled}
        onClick={onLeave}
      >
        <XMarkIcon aria-hidden="true" className="size-4" />
      </button>
    </li>
  )
}

/** Many pictures or a zip, by drop or button, named after their files. */
export function UploadPart({ onBusy }: { onBusy: (busy: boolean) => void }) {
  const held = useUploadPile(onBusy)
  const { pile, why, ready, reading, left, progress, added, error } = held
  const [page, setPage] = useState(1)
  const [over, setOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const shown = pageOf(pile, page, PAGE)
  const busy = reading || progress !== null

  return (
    <div className="space-y-3">
      <p>
        Each emoji is named after its file. PNG, GIF, JPEG or WebP, or a zip of them. Add only
        pictures you may use.
      </p>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a place to drop on; the button does the same */}
      <div
        className={`flex flex-col items-center gap-2 rounded-lg border border-dashed p-4 ${over ? 'bg-base-200' : ''}`}
        onDragOver={e => {
          e.preventDefault()
          setOver(true)
        }}
        onDragLeave={() => setOver(false)}
        onDrop={e => {
          e.preventDefault()
          setOver(false)
          if (!busy) void held.choose([...e.dataTransfer.files])
        }}
      >
        <span className="text-muted">Drop files here</span>
        <button
          type="button"
          className="btn btn-sm pointer-coarse:min-h-11"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          Choose files
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          data-testid="emoji-files"
          onChange={e => {
            void held.choose([...(e.target.files ?? [])])
            e.target.value = ''
          }}
        />
      </div>
      <div role="status" className="space-y-1">
        {reading && <p>Reading the pictures</p>}
        {left > 0 && (
          <p>
            {left} {left === 1 ? 'file was' : 'files were'} left out of the zip: not a picture, over
            512 KB or past the first 1,000.
          </p>
        )}
        {added > 0 && !progress && <p>Added {added} emoji.</p>}
        {why.size > 0 && !progress && (
          <p>
            {why.size} cannot be added yet. Change the name or leave{' '}
            {why.size === 1 ? 'it' : 'them'} out.
          </p>
        )}
      </div>
      {error && (
        <p role="alert" className="text-error">
          {error}
        </p>
      )}
      {pile.length > 0 && (
        <>
          <ul aria-label="To be added" className="grid gap-2 sm:grid-cols-2">
            {shown.items.map(one => (
              <Row
                key={one.key}
                one={one}
                why={why.get(one.key)}
                disabled={progress !== null}
                onName={name => held.rename(one.key, name)}
                onLeave={() => held.leaveOut(one.key)}
              />
            ))}
          </ul>
          <PaginationControls pagination={shown.pagination} onPageChange={setPage} />
          {progress && (
            <div>
              <progress
                className="progress w-full"
                aria-label="Adding emoji"
                value={progress.done}
                max={progress.of}
              />
              <p>
                Adding {progress.done} of {progress.of}
              </p>
            </div>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm pointer-coarse:min-h-11"
            disabled={busy || ready.length === 0}
            onClick={() => void held.send()}
          >
            Add {ready.length} emoji
          </button>
        </>
      )}
    </div>
  )
}
