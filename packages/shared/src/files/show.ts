/** How a message's files are laid out, the same on the web and on a phone. Pure. */
import { isShownImage, type MessageFile } from './index'

type Pixels = Pick<MessageFile, 'width' | 'height'>

const MOST = { width: 360, height: 256 }

/** The room an image takes, known before it loads. `most`: less where there is less of it. */
export function imageBox({ width, height }: Pixels, most = MOST) {
  const fit = (w: number, h: number) => {
    const scale = Math.min(1, most.width / w, most.height / h)
    return {
      width: Math.max(1, Math.round(w * scale)),
      height: Math.max(1, Math.round(h * scale)),
    }
  }
  return width && height ? fit(width, height) : fit(256, 192)
}

/** Pictures side by side share a height; a very wide or tall one is cut to fit the row. */
const STRIP_HEIGHT = 176
export function stripBox({ width, height }: Pixels) {
  const ratio = width && height ? width / height : 4 / 3
  return {
    width: Math.round(STRIP_HEIGHT * Math.min(2, Math.max(0.6, ratio))),
    height: STRIP_HEIGHT,
  }
}

/** Several pictures are one row, and the other files are listed below it. One alone is in the list. */
export function arranged<T extends Pick<MessageFile, 'contentType' | 'sizeBytes'>>(files: T[]) {
  const pictures = files.filter(isShownImage)
  return pictures.length > 1
    ? { strip: pictures, listed: files.filter(file => !pictures.includes(file)) }
    : { strip: [], listed: files }
}

export const typeName = ({ name, contentType }: Pick<MessageFile, 'name' | 'contentType'>) => {
  const extension = /\.([a-z0-9]{1,8})$/i.exec(name)?.[1]
  if (extension) return extension.toUpperCase()
  // What the server records for anything it will only hand over as a download says nothing.
  return contentType === 'application/octet-stream' ? 'File' : contentType || 'File'
}
