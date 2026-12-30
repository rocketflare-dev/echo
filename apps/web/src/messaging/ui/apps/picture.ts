/** A chosen file made an app's picture, in the browser: a square no bigger than `APP_PICTURE_PIXELS`. */
import {
  APP_PICTURE_MAX_BYTES,
  APP_PICTURE_PIXELS,
  APP_PICTURE_TYPES,
} from '@rocketflare/shared/apps/index'
import { readBytes, typeOf } from '../custom-emoji/pictures'

export const PICTURE_ACCEPT = APP_PICTURE_TYPES.join(',')
/** A picture larger than this is not even opened. */
const OPEN_MAX = 30 * 1024 * 1024
const REFUSED = 'Choose a PNG, JPEG or WebP picture'

/** Base64 of a PNG, its middle kept where it was not square. */
export async function appPicture(file: File): Promise<{ data: string } | { problem: string }> {
  if (file.size > OPEN_MAX) return { problem: 'That picture is too large' }
  try {
    const type: string | null = typeOf(await readBytes(file))
    if (!APP_PICTURE_TYPES.some(one => one === type)) return { problem: REFUSED }
    const image = await createImageBitmap(file)
    try {
      const side = Math.min(image.width, image.height)
      const size = Math.min(side, APP_PICTURE_PIXELS)
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const context = canvas.getContext('2d')
      if (!context) return { problem: REFUSED }
      context.imageSmoothingQuality = 'high'
      context.drawImage(
        image,
        (image.width - side) / 2,
        (image.height - side) / 2,
        side,
        side,
        0,
        0,
        size,
        size
      )
      const data = canvas.toDataURL('image/png').split(',')[1]
      if (!data) return { problem: REFUSED }
      if ((data.length / 4) * 3 > APP_PICTURE_MAX_BYTES + 2)
        return { problem: 'That picture is too large' }
      return { data }
    } finally {
      image.close()
    }
  } catch {
    return { problem: REFUSED }
  }
}
