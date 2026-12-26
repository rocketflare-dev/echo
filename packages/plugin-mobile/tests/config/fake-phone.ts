import type { SavedCipher, SavedFiles } from '../../src/native/saved/store'

/** A disk, a clock, and a cipher that refuses the wrong key or label as the real one does. */
export function fakePhone() {
  const disk = new Map<string, { bytes: Uint8Array; changedAt: number }>()
  let key = 1
  const files: SavedFiles = {
    async all() {
      return [...disk].map(([path, { bytes, changedAt }]) => ({
        path,
        size: bytes.length,
        changedAt,
      }))
    },
    async folders() {
      return [
        ...new Set([...disk.keys()].map(path => path.replace(/^own-\w+\//, '').split('/')[0])),
      ]
    },
    address: (folder, kind) => `own-${kind}/${folder}`,
    async read(path) {
      phone.onRead?.()
      return disk.get(path)?.bytes ?? null
    },
    async write(path, bytes) {
      disk.set(path, { bytes, changedAt: phone.clock })
    },
    async remove(path) {
      for (const name of [...disk.keys()]) {
        const inside = name.replace(/^own-\w+\//, '')
        if (!path || inside === path || inside.startsWith(`${path}/`)) disk.delete(name)
      }
    },
  }
  const cipher: SavedCipher = {
    seal: async (text, label) => new TextEncoder().encode(JSON.stringify([key, label, text])),
    async open(bytes, label) {
      const [was, its, text] = JSON.parse(new TextDecoder().decode(bytes))
      return was === key && its === label ? text : null
    },
    async dropKey() {
      key++
    },
    hash: async text => Buffer.from(text).toString('hex'),
  }
  const phone = {
    disk,
    files,
    cipher,
    clock: Date.UTC(2027, 0, 1),
    now: () => phone.clock,
    onRead: undefined as (() => void) | undefined,
    bytes: () => [...disk.values()].reduce((sum, { bytes }) => sum + bytes.length, 0),
  }
  return phone
}
