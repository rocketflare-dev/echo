import { pastedName } from '@rocketflare/shared/files/pasted'

/** What a browser calls a pasted screenshot or copied picture, which says nothing about it. */
const NAMELESS = /^(image\.[a-z0-9]+)?$/i

const named = (file: File, at: Date, place: number) =>
  NAMELESS.test(file.name)
    ? new File([file], pastedName(file.type, at, place), { type: file.type })
    : file

/** Where a picture was copied from, which some apps put beside it: a web address, or its place on the disk. */
const ADDRESS = /^(https?|file|blob):\S+$|^data:image\/\S+$|^(\/|~\/|[a-z]:\\).*\.\w{2,5}$/i

/**
 * The files in a paste. Text that came with them (copied from a document, say) wins and is pasted
 * as usual, unless it says only what the files are called or where they came from.
 */
export function pastedFiles(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? [])
  if (!files.length) return []
  const text = data?.getData('text/plain').trim() ?? ''
  // A Mac writes an accent in a file's name as a letter of its own, in one place and not the other.
  const names = new Set(files.map(file => file.name.normalize()))
  const lines = text.split(/\r?\n/).map(line => line.trim())
  if (!lines.every(line => !line || names.has(line.normalize()) || ADDRESS.test(line))) return []
  const now = new Date()
  return files.map((file, i) => named(file, now, i))
}
