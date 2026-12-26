/** The phone's side of `./store`: files in the app's own folder, their key in its secure store. */
import {
  AESEncryptionKey,
  AESSealedData,
  aesDecryptAsync,
  aesEncryptAsync,
  CryptoDigestAlgorithm,
  digestStringAsync,
} from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import type { FolderKind, SavedCipher, SavedFiles } from './store'

const root = () => new Directory(Paths.document, 'saved')
/** The app's own files, a folder for each scope as the records have. */
const own = (kind: FolderKind) =>
  new Directory(kind === 'cache' ? Paths.cache : Paths.document, 'saved-files')
const roots = () => [root(), own('files'), own('cache')]
const KEY = 'mobile.saved.key'
export const ON_THIS_PHONE = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
} satisfies SecureStore.SecureStoreOptions

export const deviceFiles: SavedFiles = {
  async all() {
    if (!root().exists) return []
    return root()
      .list()
      .flatMap(folder => (folder instanceof Directory ? folder.list() : []))
      .flatMap(file =>
        file instanceof File
          ? [
              {
                path: `${file.parentDirectory.name}/${file.name}`,
                size: file.size,
                changedAt: file.modificationTime ?? 0,
              },
            ]
          : []
      )
  },
  async folders() {
    const names = roots()
      .filter(folder => folder.exists)
      .flatMap(folder => folder.list())
      .flatMap(one => (one instanceof Directory ? [one.name] : []))
    return [...new Set(names)]
  },
  address: (folder, kind) => new Directory(own(kind), folder).uri,
  async read(path) {
    const file = new File(root(), path)
    return file.exists ? file.bytes() : null
  },
  async write(path, bytes) {
    const file = new File(root(), path)
    file.parentDirectory.create({ intermediates: true, idempotent: true })
    await file.write(bytes)
  },
  async remove(path) {
    for (const from of roots()) {
      const folder = path ? new Directory(from, path) : from
      if (folder.exists) folder.delete()
    }
    if (!path.includes('/')) return
    const file = new File(root(), path)
    if (file.exists) file.delete()
  },
}

const bytesOf = (text: string) => new TextEncoder().encode(text)

export function deviceCipher(): SavedCipher {
  let loaded: AESEncryptionKey | null = null

  async function key(make: boolean): Promise<AESEncryptionKey | null> {
    if (loaded) return loaded
    const stored = await SecureStore.getItemAsync(KEY, ON_THIS_PHONE)
    if (stored) loaded = await AESEncryptionKey.import(stored, 'base64')
    else if (make) {
      const fresh = await AESEncryptionKey.generate()
      await SecureStore.setItemAsync(KEY, await fresh.encoded('base64'), ON_THIS_PHONE)
      loaded = fresh
    }
    return loaded
  }

  return {
    async seal(text, label) {
      const sealed = await aesEncryptAsync(bytesOf(text), (await key(true)) as AESEncryptionKey, {
        additionalData: bytesOf(label),
      })
      return sealed.combined()
    },
    async open(bytes, label) {
      const mine = await key(false)
      if (!mine) return null
      try {
        const sealed = AESSealedData.fromCombined(bytes)
        const text = await aesDecryptAsync(sealed, mine, { additionalData: bytesOf(label) })
        return new TextDecoder().decode(text)
      } catch {
        return null
      }
    },
    async dropKey() {
      loaded = null
      await SecureStore.deleteItemAsync(KEY, ON_THIS_PHONE)
    },
    hash: text => digestStringAsync(CryptoDigestAlgorithm.SHA256, text),
  }
}
