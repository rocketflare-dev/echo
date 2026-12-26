/** Loads a file whole, then gives it to another app or saves it to the phone. */
import type { MessageFile } from '@rocketflare/shared/files/index'
import { fileUrl } from '@rocketflare/shared/files/index'
import { useEffect, useRef, useState } from 'react'
import { useFiles } from './FilesProvider'
import { openElsewhere, saveToPhone } from './hand-over'
import { type Asked, failureOf, safeName } from './shown'

type To = 'open' | 'save'
const NOTHING: { doing?: To; gone?: number; problem?: string; saved?: boolean } = {}

export function useHandOver(file: MessageFile) {
  const { shown } = useFiles()
  const [now, setNow] = useState(NOTHING)
  const asked = useRef<Asked>(undefined)
  const stop = () => {
    asked.current?.leave()
    asked.current = undefined
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when it leaves the screen
  useEffect(() => stop, [])

  const hand = async (to: To) => {
    if (asked.current) return
    const { id, name, contentType, sizeBytes } = file
    let percent = -1
    const mine = shown.ask(fileUrl(id), safeName(name), bytes => {
      const next = Math.min(100, Math.floor((bytes * 100) / Math.max(1, sizeBytes)))
      if (next === percent || asked.current !== mine) return
      percent = next
      setNow({ doing: to, gone: next / 100 })
    })
    asked.current = mine
    setNow({ doing: to })
    const say = (problem?: string, saved = false) => {
      if (asked.current !== mine) return
      stop()
      setNow({ problem, saved })
    }
    let uri: string
    try {
      uri = await mine.uri
    } catch (error) {
      const why =
        failureOf(error) === 'gone' ? 'is no longer available.' : 'did not load. Try again.'
      return say(`${name} ${why}`)
    }
    // They cancelled, or went elsewhere, as it came.
    if (asked.current !== mine) return
    try {
      if (to === 'save') return say(undefined, await saveToPhone(uri, safeName(name), contentType))
      if (!(await openElsewhere(uri, contentType)))
        return say('No app on this phone opens this kind of file. You can save it instead.')
      say()
    } catch {
      // Android may have emptied the cache since.
      shown.forget(fileUrl(id))
      say(to === 'save' ? `${name} was not saved. Try again.` : `${name} did not open. Try again.`)
    }
  }
  return {
    ...now,
    hand,
    cancel: () => {
      stop()
      setNow(NOTHING)
    },
  }
}
