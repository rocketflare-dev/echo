import { DocumentIcon, PlusIcon, XMarkIcon } from '@heroicons/react/24/outline'
import { formatBytes } from '@rocketflare/kit-sdk/ui-kit'
import { useRef } from 'react'
import { type Attachment, addFiles, type Box, removeFile, retryUpload } from './attachments'

export function AttachButton({ box }: { box: Box }) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <button
        type="button"
        className="btn btn-sm btn-circle border-transparent bg-[color:var(--surface-inset)] pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label="Attach files"
        title="Attach files"
        onClick={() => input.current?.click()}
      >
        <PlusIcon aria-hidden="true" className="size-5" />
      </button>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={e => {
          addFiles(box, Array.from(e.target.files ?? []))
          // Choosing the same file again must still say so.
          e.target.value = ''
        }}
      />
    </>
  )
}

function Chosen({ box, one, onRemoved }: { box: Box; one: Attachment; onRemoved: () => void }) {
  const { name, size } = one.source
  return (
    <li className="surface-inset flex max-w-full items-center gap-2 rounded-md p-1 pl-2 text-xs">
      {one.preview ? (
        <img src={one.preview} alt="" className="size-10 shrink-0 rounded object-cover" />
      ) : (
        <DocumentIcon aria-hidden="true" className="size-6 shrink-0" />
      )}
      <span className="min-w-0 w-40">
        <span className="block truncate font-medium" title={name}>
          {name}
        </span>
        <span className="block text-muted tabular-nums">{formatBytes(size)}</span>
        {one.status === 'uploading' && (
          <progress
            className="progress progress-primary block h-1"
            aria-label={`Uploading ${name}`}
          />
        )}
        {one.status === 'failed' && (
          <span className="block text-error">Not uploaded. {one.reason}</span>
        )}
      </span>
      {one.status === 'failed' && (
        <button
          type="button"
          className="btn btn-outline btn-xs pointer-coarse:min-h-11"
          aria-label={`Try ${name} again`}
          onClick={() => retryUpload(box, one)}
        >
          Retry
        </button>
      )}
      <button
        type="button"
        className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
        aria-label={`Remove ${name}`}
        title="Remove"
        onClick={() => {
          removeFile(box, one.key)
          onRemoved()
        }}
      >
        <XMarkIcon aria-hidden="true" className="size-4" />
      </button>
    </li>
  )
}

/** The files waiting to be sent, and why any were turned away. */
export function ComposerFiles({
  box,
  items,
  refused,
  onRemoved,
}: {
  box: Box
  items: Attachment[]
  refused: string[]
  /** The button that had focus has gone. */
  onRemoved: () => void
}) {
  const uploading = items.filter(one => one.status === 'uploading').length
  const failed = items.some(one => one.status === 'failed')
  return (
    <>
      {refused.length > 0 && (
        <ul role="alert" className="pb-1 text-error text-xs">
          {refused.map((line, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two files can share a name
            <li key={i}>{line}</li>
          ))}
        </ul>
      )}
      {items.length > 0 && (
        <ul
          aria-label="Files to send"
          className="flex max-h-40 flex-wrap gap-2 overflow-y-auto pb-2"
        >
          {items.map(one => (
            <Chosen key={one.key} box={box} one={one} onRemoved={onRemoved} />
          ))}
        </ul>
      )}
      <p role="status" className={uploading || failed ? 'pb-1 text-muted text-xs' : 'sr-only'}>
        {uploading > 0
          ? `Uploading ${uploading} ${uploading === 1 ? 'file' : 'files'}. You can send when it finishes.`
          : failed
            ? 'Retry or remove the file that did not upload, then send.'
            : items.length > 0
              ? 'Ready to send'
              : ''}
      </p>
    </>
  )
}
