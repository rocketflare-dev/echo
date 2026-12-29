/** A chosen file made ready to send, in the browser: what it is, by its first bytes, and small enough. */
import { EMOJI_MAX_BYTES, EMOJI_PIXELS } from '@rocketflare/shared/custom-emoji/index'

export interface Picture {
  /** Base64. Null when it cannot be sent. */
  data: string | null
  type: string | null
  problem: 'not_a_picture' | 'too_large' | null
}

/** A still picture larger than this is not even opened. */
const OPEN_MAX = 30 * 1024 * 1024

const ascii = (bytes: Uint8Array, from: number, to: number) =>
  String.fromCharCode(...bytes.subarray(from, to))

export function typeOf(bytes: Uint8Array) {
  if (ascii(bytes, 1, 4) === 'PNG' && bytes[0] === 0x89) return 'image/png'
  if (ascii(bytes, 0, 4) === 'GIF8') return 'image/gif'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 12) === 'WEBP') return 'image/webp'
  return null
}

/** A canvas would keep only its first frame, so it is sent as it is. */
export function isAnimated(type: string, bytes: Uint8Array) {
  if (type === 'image/gif') return true
  if (type === 'image/webp') return ascii(bytes, 12, 16) === 'VP8X' && ((bytes[20] ?? 0) & 2) !== 0
  if (type !== 'image/png') return false
  // An animated PNG says so before its first picture data.
  for (let at = 8; at + 8 <= bytes.length; ) {
    const length = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0)
    const chunk = ascii(bytes, at + 4, at + 8)
    if (chunk === 'acTL') return true
    if (chunk === 'IDAT') return false
    at += length + 12
  }
  return false
}

export function base64Of(bytes: Uint8Array) {
  let binary = ''
  for (let at = 0; at < bytes.length; at += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(binary)
}

export const readBytes = (file: Blob) =>
  new Promise<Uint8Array>((done, failed) => {
    const reader = new FileReader()
    reader.onload = () => done(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => failed(reader.error)
    reader.readAsArrayBuffer(file)
  })

/** Made no bigger than `EMOJI_PIXELS` each way, keeping its shape and transparency. Null: small already. */
async function shrink(file: Blob) {
  const image = await createImageBitmap(file)
  try {
    const scale = EMOJI_PIXELS / Math.max(image.width, image.height)
    if (scale >= 1) return null
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) return null
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png').split(',')[1] ?? null
  } finally {
    image.close()
  }
}

const refused = (problem: Picture['problem']): Picture => ({ data: null, type: null, problem })
const sizeOf = (base64: string) =>
  (base64.length / 4) * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0)

export async function readPicture(file: File): Promise<Picture> {
  if (file.size > OPEN_MAX) return refused('too_large')
  try {
    const bytes = await readBytes(file)
    let type: string | null = typeOf(bytes)
    if (!type) return refused('not_a_picture')
    let data: string | null = null
    if (!isAnimated(type, bytes) && typeof createImageBitmap === 'function') {
      data = await shrink(file)
      if (data) type = 'image/png'
    }
    if (!data) {
      if (bytes.length > EMOJI_MAX_BYTES) return refused('too_large')
      data = base64Of(bytes)
    }
    return sizeOf(data) > EMOJI_MAX_BYTES ? refused('too_large') : { data, type, problem: null }
  } catch {
    return refused('not_a_picture')
  }
}
