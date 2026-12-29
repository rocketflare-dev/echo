/** The pictures in a zip, opened in the browser. `fflate` is fetched only when one is dropped. */
import { EMOJI_MAX_BYTES, EMOJI_ZIP_MAX } from '@rocketflare/shared/custom-emoji/index'
import { readBytes } from './pictures'

export const isZip = (file: File) => /\.zip$/i.test(file.name)

const PICTURE = /\.(png|gif|jpe?g|webp)$/i
/** A folder, or what a computer put there by itself. */
const isJunk = (path: string) =>
  path.endsWith('/') || path.split('/').some(part => part === '__MACOSX' || part.startsWith('.'))

/** `left`: files in it that were not taken. A file too large or past the most is never unpacked. */
export async function openZip(file: File): Promise<{ files: File[]; left: number }> {
  const { unzipSync } = await import('fflate')
  let taken = 0
  let left = 0
  const entries = unzipSync(await readBytes(file), {
    filter: ({ name, size, originalSize }) => {
      if (isJunk(name)) return false
      const fits =
        PICTURE.test(name) &&
        originalSize <= EMOJI_MAX_BYTES &&
        // What is stored as it is takes its packed size.
        size <= EMOJI_MAX_BYTES + 1024 &&
        taken < EMOJI_ZIP_MAX
      if (fits) taken++
      else left++
      return fits
    },
  })
  const files = Object.entries(entries).map(
    ([path, bytes]) => new File([bytes.slice()], path.split('/').pop() ?? path)
  )
  return { files, left }
}
