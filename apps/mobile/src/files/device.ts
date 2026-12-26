/**
 * The phone's side of the files: two folders that go with the session (`Saved.folder`). `unsent` has the copies of what
 * is still to be sent; `shown`, in the cache, what was loaded since the app opened.
 */

import type { CreateUploadResponse } from '@rocketflare/kit-contracts/uploads'
import { ApiError, type MobileApi, type Saved } from '@rocketflare/plugin-mobile/native'
import { isInlineImage } from '@rocketflare/shared/files/index'
import { randomUUID } from 'expo-crypto'
import { Directory, File, FileMode, Paths, UploadType } from 'expo-file-system'
import { originalOf } from '../server/routes'
import type { Found } from './chosen'
import { HEAD_BYTES, pictureSize } from './picture-size'
import type { SendingFile } from './sending'
import type { Copy, HowCopied } from './shown'
import type { HowUpload } from './upload'

const deleted = (one: File | Directory) => {
  try {
    if (one.exists) one.delete()
  } catch {
    // What is left goes when the app next opens, or with the session.
  }
}

/** The pickers leave a copy of what was chosen, or photographed, in the cache. */
export function clearPicked() {
  for (const name of ['ImagePicker', 'DocumentPicker']) deleted(new Directory(Paths.cache, name))
}

export type PhoneFiles = ReturnType<typeof createPhoneFiles>

export function createPhoneFiles(saved: Saved | null, api: MobileApi) {
  const folder = async (kind: 'files' | 'cache', name: string) => {
    const address = await saved?.folder(kind)
    if (!address) throw new Error('Nobody is signed in')
    return new Directory(address, name)
  }
  const made = (directory: Directory) => {
    directory.create({ intermediates: true, idempotent: true })
    return directory
  }
  /** What an earlier run of the app left there is of no use to this one. */
  const cache = folder('cache', 'shown').then(shown => {
    deleted(shown)
    return shown
  })
  cache.catch(() => {})
  /** Once the folder is known. A file is only ever put in it, or read from a record, after that. */
  let unsent: Directory | undefined
  const unsentFolder = folder('files', 'unsent').then(found => {
    unsent = found
    return found
  })
  unsentFolder.catch(() => {})

  return {
    ready: () => unsentFolder.then(() => {}),

    /** Where a file that waits to be sent is. */
    uriOf: ({ key }: Pick<SendingFile, 'key'>) => (unsent ? new File(unsent, key).uri : null),

    async keep({ uri, name, contentType, size }: Found): Promise<SendingFile> {
      const key = randomUUID()
      const copy = new File(made(await unsentFolder), key)
      try {
        await new File(uri).copy(copy)
        const pixels = isInlineImage(contentType) ? await sizeOf(copy) : null
        const { width = null, height = null } = pixels ?? {}
        return { key, name, contentType, sizeBytes: copy.size || size, width, height }
      } catch (error) {
        deleted(copy)
        throw error
      } finally {
        // The picker's own copy, never somebody's file.
        if (uri.startsWith(Paths.cache.uri)) deleted(new File(uri))
      }
    },

    drop(files: readonly SendingFile[]) {
      if (unsent) for (const { key } of files) deleted(new File(unsent, key))
    },

    /** Deletes every copy that no message needs. */
    async keepOnly(files: readonly SendingFile[]) {
      const keys = new Set(files.map(file => file.key))
      const all = await unsentFolder
      if (all.exists) for (const one of all.list()) if (!keys.has(one.name)) deleted(one)
    },

    has: async ({ key }: SendingFile) => new File(await unsentFolder, key).exists,

    async put(ticket: CreateUploadResponse, file: SendingFile, { signal, onSent }: HowUpload) {
      // This client has no cookies: the address is its own credential.
      const { status } = await new File(await unsentFolder, file.key).upload(ticket.url, {
        httpMethod: ticket.method,
        uploadType: UploadType.BINARY_CONTENT,
        headers: ticket.headers,
        signal,
        onProgress: ({ bytesSent }) => onSent(bytesSent),
      })
      return status
    },

    async copy(path: string, { name, signal, onBytes }: HowCopied): Promise<Copy> {
      const place = made(new Directory(await cache, randomUUID()))
      const file = new File(place, name)
      let bytes = 0
      try {
        file.create()
        const to = file.open(FileMode.WriteOnly)
        const how = {
          signal,
          async onBytes(part: Uint8Array) {
            await to.writeBytes(part)
            bytes += part.length
            onBytes(bytes)
          },
        }
        try {
          await api.download(path, how).catch(error => {
            const original = error instanceof ApiError && error.unknownRoute && originalOf(path)
            if (!original) throw error
            return api.download(original, how)
          })
        } finally {
          to.close()
        }
        // Signed out meanwhile.
        await folder('cache', 'shown')
        return { uri: file.uri, bytes }
      } catch (error) {
        deleted(place)
        throw error
      }
    },

    /** The copy, with the folder made for it alone. */
    remove: (uri: string) => deleted(new File(uri).parentDirectory),
  }
}

async function sizeOf(file: File) {
  const from = file.open(FileMode.ReadOnly)
  try {
    return pictureSize(await from.readBytes(HEAD_BYTES))
  } finally {
    from.close()
  }
}
