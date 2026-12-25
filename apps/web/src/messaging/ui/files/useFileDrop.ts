import { type DragEvent, useState } from 'react'

const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer.types).includes('Files')

/** Files dragged from the desktop onto an area. Dragged text is left to the browser. */
export function useFileDrop(enabled: boolean, onFiles: (files: File[]) => void) {
  const [over, setOver] = useState(false)
  const accept = (e: DragEvent) => {
    if (!hasFiles(e)) return
    // Even where nothing can be shared: the browser would otherwise leave Echo to open the file.
    e.preventDefault()
    e.dataTransfer.dropEffect = enabled ? 'copy' : 'none'
    setOver(enabled)
  }
  return {
    over,
    handlers: {
      onDragEnter: accept,
      onDragOver: accept,
      onDragLeave: (e: DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      },
      onDrop: (e: DragEvent) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        setOver(false)
        if (enabled) onFiles(Array.from(e.dataTransfer.files))
      },
    },
  }
}
