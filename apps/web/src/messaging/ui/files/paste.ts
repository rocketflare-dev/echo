/** What a browser calls a pasted screenshot or copied picture, which says nothing about it. */
const NAMELESS = /^(image\.[a-z0-9]+)?$/i

const two = (n: number) => String(n).padStart(2, '0')

function named(file: File, at: Date, place: number): File {
  if (!NAMELESS.test(file.name)) return file
  const day = `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`
  const time = `${two(at.getHours())}.${two(at.getMinutes())}.${two(at.getSeconds())}`
  const extension = /^image\/(\w+)/.exec(file.type)?.[1]?.replace('jpeg', 'jpg')
  const nth = place ? ` (${place + 1})` : ''
  const name = `Pasted image ${day} ${time}${nth}${extension ? `.${extension}` : ''}`
  return new File([file], name, { type: file.type })
}

/**
 * The files in a paste. Text that came with them (copied from a document, say) wins and is pasted
 * as usual, unless it is only the files' own names, which is what a file manager puts there.
 */
export function pastedFiles(data: DataTransfer | null): File[] {
  const files = Array.from(data?.files ?? [])
  if (!files.length) return []
  const text = data?.getData('text/plain').trim() ?? ''
  const names = new Set(files.map(file => file.name))
  if (!text.split(/\r?\n/).every(line => !line || names.has(line))) return []
  const now = new Date()
  return files.map((file, i) => named(file, now, i))
}
