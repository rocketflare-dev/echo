import { ArrowDownTrayIcon, DocumentIcon, PaperClipIcon } from '@heroicons/react/24/outline'
import { formatBytes, Modal } from '@rocketflare/kit-sdk/ui-kit'
import { fileUrl, isInlineImage, type MessageFile } from '@rocketflare/shared/files/index'
import { useRef, useState } from 'react'

const MAX_WIDTH = 360
const MAX_HEIGHT = 256

/** The room an image takes, known before it loads. */
export function imageBox({ width, height }: Pick<MessageFile, 'width' | 'height'>) {
  if (!width || !height) return { width: 256, height: 192 }
  const scale = Math.min(1, MAX_WIDTH / width, MAX_HEIGHT / height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

const typeName = ({ name, contentType }: MessageFile) => {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]
  if (extension) return extension.toUpperCase()
  // What the server records for anything it will only hand over as a download says nothing.
  return contentType === 'application/octet-stream' ? 'File' : contentType || 'File'
}

function Image({ file }: { file: MessageFile }) {
  const [gone, setGone] = useState(false)
  const [open, setOpen] = useState(false)
  const opener = useRef<HTMLButtonElement>(null)
  const { width, height } = imageBox(file)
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
          src={fileUrl(file.id)}
          alt={file.name}
          width={width}
          height={height}
          loading="lazy"
          className="h-full w-full object-contain"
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
            className="mx-auto max-h-[65vh] max-w-full object-contain"
          />
        </Modal>
      )}
    </>
  )
}

function Row({ file }: { file: MessageFile }) {
  return (
    <a
      href={fileUrl(file.id)}
      download={file.name}
      className="surface-inset flex w-full max-w-sm items-center gap-2 rounded-md px-2 py-1 pointer-coarse:min-h-11"
    >
      <DocumentIcon aria-hidden="true" className="size-6 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-link" title={file.name}>
          {file.name}
        </span>
        <span className="block text-muted text-xs tabular-nums">
          {typeName(file)}, {formatBytes(file.sizeBytes)}
        </span>
      </span>
      <ArrowDownTrayIcon aria-hidden="true" className="size-4 shrink-0" />
      <span className="sr-only">Download</span>
    </a>
  )
}

/** A message's files, in the order they were attached. */
export function MessageFiles({ files }: { files: MessageFile[] }) {
  if (files.length === 0) return null
  return (
    <ul aria-label="Files" className="flex flex-col items-start gap-1 py-1 pl-9">
      {files.map(file => (
        <li key={file.id} className="flex w-full max-w-full">
          {isInlineImage(file.contentType) ? <Image file={file} /> : <Row file={file} />}
        </li>
      ))}
    </ul>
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
