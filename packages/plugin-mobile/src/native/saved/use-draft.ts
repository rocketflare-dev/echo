import { useEffect, useRef } from 'react'
import { z } from 'zod'
import type { Saved } from './store'

const WAIT_MS = 400

/** Keeps unsent text on the phone, and hands back what was kept when the screen opens. */
export function useDraft(
  saved: Saved | null,
  name: string,
  text: string,
  onFound: (text: string) => void
) {
  const latest = useRef({ name, text, kept: '', keptAs: name })
  latest.current.name = name
  latest.current.text = text
  const found = useRef(onFound)

  // The name changes when a new chat gets its id: what is on screen is then newer than any draft.
  useEffect(() => {
    let here = true
    saved?.read(latest.current.name, z.string()).then(record => {
      if (!record || !here) return
      latest.current.kept = record.value
      found.current(record.value)
    })
    return () => {
      here = false
    }
  }, [saved])

  useEffect(() => {
    const now = latest.current
    if (now.keptAs !== name) Object.assign(now, { kept: '', keptAs: name })
    if (text === now.kept) return
    const timer = setTimeout(() => {
      now.kept = text
      if (text) saved?.write(name, text)
      else saved?.remove(name)
    }, WAIT_MS)
    return () => clearTimeout(timer)
  }, [saved, name, text])

  // Leaving within that time still keeps it, or forgets what was cleared.
  useEffect(
    () => () => {
      const now = latest.current
      if (now.text === now.kept) return
      if (now.text) saved?.write(now.name, now.text)
      else saved?.remove(now.name)
    },
    [saved]
  )
}
