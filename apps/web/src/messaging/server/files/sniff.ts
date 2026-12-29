/** Do an inline image's first bytes match the type it was declared as? */
import type { StorageService } from '@rocketflare/kit-sdk/types'

const ascii = (text: string) => [...text].map(c => c.charCodeAt(0))
const startsWith = (bytes: Uint8Array, magic: number[], at = 0) =>
  magic.every((byte, i) => bytes[at + i] === byte)

const SIGNATURES: Record<string, (bytes: Uint8Array) => boolean> = {
  'image/png': b => startsWith(b, [0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a]),
  'image/jpeg': b => startsWith(b, [0xff, 0xd8, 0xff]),
  'image/gif': b => startsWith(b, ascii('GIF87a')) || startsWith(b, ascii('GIF89a')),
  'image/webp': b => startsWith(b, ascii('RIFF')) && startsWith(b, ascii('WEBP'), 8),
}

/** The type of the picture these bytes begin, of those above; else null. */
export const pictureType = (bytes: Uint8Array): string | null =>
  Object.entries(SIGNATURES).find(([, matches]) => matches(bytes))?.[0] ?? null

const HEAD_BYTES = 12

/** Reads the first chunks only, then lets the rest go. */
async function firstBytes(storage: StorageService, key: string): Promise<Uint8Array> {
  const head = new Uint8Array(HEAD_BYTES)
  const object = await storage.get(key)
  if (!object) return head
  const reader = object.body.getReader()
  let filled = 0
  while (filled < HEAD_BYTES) {
    const { done, value } = await reader.read()
    if (done) break
    const part = value.subarray(0, HEAD_BYTES - filled)
    head.set(part, filled)
    filled += part.length
  }
  await reader.cancel().catch(() => {})
  return head
}

export async function isWhatItSays(
  storage: StorageService,
  key: string,
  contentType: string
): Promise<boolean> {
  const matches = SIGNATURES[contentType]
  return matches ? matches(await firstBytes(storage, key)) : false
}
