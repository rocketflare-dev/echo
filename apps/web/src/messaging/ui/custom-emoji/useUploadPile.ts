/** Pictures chosen, checked, and added a batch at a time. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { addedEmojiSchema, nameFrom } from '@rocketflare/shared/custom-emoji/index'
import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { customEmojiKeys } from '../query-keys'
import { readPicture } from './pictures'
import { batches, type Picked, problems } from './pile'
import { EMOJI_URL, emojiByName, useCustomEmoji } from './useCustomEmoji'
import { useStandardNames } from './useStandardNames'
import { isZip, openZip } from './zip'

export function useUploadPile(onBusy: (busy: boolean) => void) {
  const client = useQueryClient()
  const here = emojiByName(useCustomEmoji().data?.items ?? [])
  const standard = useStandardNames()
  const [pile, setPile] = useState<Picked[]>([])
  const [reading, setReading] = useState(false)
  const [left, setLeft] = useState(0)
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null)
  const [added, setAdded] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const next = useRef(0)
  const why = problems(pile, { here, standard })
  const ready = pile.filter(one => !why.has(one.key))

  const choose = async (chosen: File[]) => {
    setReading(true)
    setError(null)
    setAdded(0)
    let out = 0
    const files: File[] = []
    for (const file of chosen) {
      if (!isZip(file)) {
        files.push(file)
        continue
      }
      try {
        const opened = await openZip(file)
        files.push(...opened.files)
        out += opened.left
      } catch {
        setError(`${file.name} could not be opened`)
      }
    }
    const read: Picked[] = []
    for (const file of files)
      read.push({
        ...(await readPicture(file)),
        key: next.current++,
        file: file.name,
        name: nameFrom(file.name),
        refused: null,
      })
    setPile(held => [...held, ...read])
    setLeft(out)
    setReading(false)
  }

  const rename = (key: number, name: string) =>
    setPile(held => held.map(one => (one.key === key ? { ...one, name, refused: null } : one)))
  const leaveOut = (key: number) => setPile(held => held.filter(one => one.key !== key))

  const send = async () => {
    const all = ready
    setError(null)
    setAdded(0)
    setProgress({ done: 0, of: all.length })
    onBusy(true)
    let done = 0
    try {
      for (const batch of batches(all, one => one.data?.length ?? 0)) {
        const answer = await api.post(
          EMOJI_URL,
          { items: batch.map(one => ({ name: one.name, data: one.data ?? '' })) },
          { schema: addedEmojiSchema, showErrorToast: false }
        )
        const said = new Map(batch.map((one, i) => [one.key, answer.items[i]?.refused ?? null]))
        setPile(held =>
          held.flatMap(one => {
            if (!said.has(one.key)) return [one]
            const refused = said.get(one.key) ?? null
            return refused ? [{ ...one, refused }] : []
          })
        )
        setAdded(n => n + answer.items.filter(one => !one.refused).length)
        done += batch.length
        setProgress({ done, of: all.length })
      }
    } catch (failed) {
      setError(failed instanceof Error ? failed.message : 'They could not be added')
    } finally {
      setProgress(null)
      onBusy(false)
      void client.invalidateQueries({ queryKey: customEmojiKeys.all })
    }
  }

  return { pile, why, ready, reading, left, progress, added, error, choose, rename, leaveOut, send }
}
