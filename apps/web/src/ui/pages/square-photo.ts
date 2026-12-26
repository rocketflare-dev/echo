/**
 * A profile photo made small before it is uploaded: it is drawn beside every message, and one from a
 * phone's camera is several megabytes. Done in the browser, so the original, with the place it was taken,
 * never leaves the computer.
 */

/** Twice the size a profile shows it at (`.person-avatar[data-size="lg"]`), for sharp screens. */
export const PHOTO_SIZE = 320

/** The largest square in the middle of a picture, and the side to draw it at: never enlarged. */
export function squareOf(width: number, height: number) {
  const from = Math.min(width, height)
  return {
    x: Math.floor((width - from) / 2),
    y: Math.floor((height - from) / 2),
    from,
    to: Math.min(from, PHOTO_SIZE),
  }
}

/** Rejects for a file the browser cannot read as a picture. A GIF comes back still. */
export async function squarePhoto(file: File): Promise<File> {
  const image = await createImageBitmap(file)
  try {
    const { x, y, from, to } = squareOf(image.width, image.height)
    const canvas = document.createElement('canvas')
    canvas.width = to
    canvas.height = to
    const context = canvas.getContext('2d')
    if (!context) throw new Error('This browser cannot draw the picture')
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, x, y, from, from, 0, 0, to, to)
    const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/webp', 0.85))
    if (!blob) throw new Error('This browser cannot save the picture')
    // A browser that cannot write WebP answers with a PNG.
    const ending = blob.type === 'image/webp' ? 'webp' : 'png'
    return new File([blob], `photo.${ending}`, { type: blob.type })
  } finally {
    image.close()
  }
}
