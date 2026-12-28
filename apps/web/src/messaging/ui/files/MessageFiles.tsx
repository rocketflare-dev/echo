import { ArrowDownTrayIcon, DocumentIcon, PaperClipIcon } from '@heroicons/react/24/outline'
import { formatBytes, Modal, usePermissions } from '@rocketflare/kit-sdk/ui-kit'
import { fileUrl, isShownImage, type MessageFile, shownUrl } from '@rocketflare/shared/files/index'
import { isKnowledgeFile } from '@rocketflare/shared/files/knowledge'
import { arranged, imageBox, stripBox, typeName } from '@rocketflare/shared/files/show'
import { useRef, useState } from 'react'
import { FileKnowledge } from './FileKnowledge'

export { imageBox, stripBox }

function Image({ file, strip = false }: { file: MessageFile; strip?: boolean }) {
  const [gone, setGone] = useState(false)
  const [open, setOpen] = useState(false)
  const [full, setFull] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const { width, height } = strip ? stripBox(file) : imageBox(file)
  const style = { width, maxWidth: '100%', aspectRatio: `${width} / ${height}` }
  const close = () => {
    setOpen(false)
    requestAnimationFrame(() => opener.current?.focus())
  }
  if (gone)
    return (
      <p
        style={style}
        className="surface-inset flex items-center justify-center rounded-md p-1 text-center text-muted text-xs"
      >
        {file.name} is no longer available
      </p>
    )
  return (
    <>
      <button
        ref={opener}
        type="button"
        style={style}
        className="surface-inset block overflow-hidden rounded-md pointer-coarse:min-h-11"
        aria-haspopup="dialog"
        title={`Open ${file.name}`}
        onClick={() => setOpen(true)}
      >
        <img
          src={shownUrl(file)}
          alt={file.name}
          width={width}
          height={height}
          loading="lazy"
          className={`h-full w-full ${strip ? 'object-cover' : 'object-contain'}`}
          onError={() => setGone(true)}
        />
      </button>
      {open && (
        <Modal
          open
          onClose={close}
          title={<span className="break-all">{file.name}</span>}
          className="max-w-5xl"
          actions={
            <a
              className="btn btn-sm pointer-coarse:min-h-11"
              href={fileUrl(file.id)}
              download={file.name}
            >
              Download
            </a>
          }
        >
          <img
            src={fileUrl(file.id)}
            alt={file.name}
            width={file.width ?? undefined}
            height={file.height ?? undefined}
            // The small copy, already here, until the original is.
            style={
              full ? undefined : { background: `center / contain no-repeat url(${shownUrl(file)})` }
            }
            className="mx-auto max-h-[65vh] max-w-full object-contain"
            onLoad={() => setFull(true)}
          />
        </Modal>
      )}
    </>
  )
}

/** The card downloads the file; the button at its end, a sibling of the link, adds it to the Knowledge base. */
function Row({ file, addable }: { file: MessageFile; addable: boolean }) {
  return (
    <div className="surface-inset flex w-full max-w-sm items-center rounded-md">
      <a
        href={fileUrl(file.id)}
        download={file.name}
        title={`Download ${file.name}`}
        className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1 pointer-coarse:min-h-11"
      >
        <DocumentIcon aria-hidden="true" className="size-6 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium text-link">{file.name}</span>
          <span className="block text-muted text-xs tabular-nums">
            {typeName(file)}, {formatBytes(file.sizeBytes)}
          </span>
        </span>
        <ArrowDownTrayIcon aria-hidden="true" className="size-4 shrink-0" />
        <span className="sr-only">Download</span>
      </a>
      {addable && <FileKnowledge file={file} />}
    </div>
  )
}

/**
 * A message's files, in the order they were attached: several pictures in one row, then the rest.
 * `sent`: the message is saved, so its documents can be added to the Knowledge base.
 */
export function MessageFiles({ files, sent = false }: { files: MessageFile[]; sent?: boolean }) {
  const { can } = usePermissions()
  if (files.length === 0) return null
  const { strip, listed } = arranged(files)
  return (
    <div className="flex flex-col items-start gap-1 py-1 pl-9">
      {strip.length > 0 && (
        <ul aria-label="Pictures" className="flex max-w-full gap-2 overflow-x-auto pb-1">
          {strip.map(file => (
            <li key={file.id} className="flex shrink-0">
              <Image file={file} strip />
            </li>
          ))}
        </ul>
      )}
      {listed.length > 0 && (
        <ul aria-label="Files" className="flex w-full flex-col items-start gap-1">
          {listed.map(file => (
            <li key={file.id} className="flex w-full max-w-full">
              {isShownImage(file) ? (
                <Image file={file} />
              ) : (
                <Row
                  file={file}
                  addable={sent && isKnowledgeFile(file) && can('create', 'Document')}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** In a list of messages from many places: the names, so a message of files alone says something. */
export function FileNames({ files }: { files: MessageFile[] }) {
  if (files.length === 0) return null
  return (
    <span className="flex items-center gap-1 text-muted text-xs">
      <PaperClipIcon aria-hidden="true" className="size-3 shrink-0" />
      <span className="truncate">{files.map(file => file.name).join(', ')}</span>
    </span>
  )
}
