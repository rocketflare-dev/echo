import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react'
import type { TextInput } from 'react-native'
import { type Box, type Selection, selected, typed } from './box'

/** A box to write in: what the phone says of it, in the order it says it, and what the app puts there. */
export function useBox(first: Box | (() => Box), echo: boolean) {
  const [box, setBox] = useState(first)
  /** As it is now. What is drawn can be a letter behind, and a quick tap on Send must not leave it out. */
  const latest = useRef(box)
  const input = useRef<ComponentRef<typeof TextInput>>(null)
  /** Counts the times the app itself moved the caret, which the phone must then be told. */
  const [moved, setMoved] = useState(0)
  useEffect(() => {
    if (!moved) return
    const { end } = latest.current.selection
    input.current?.focus()
    input.current?.setSelection(end, end)
  }, [moved])

  const acts = useMemo(() => {
    /** With the caret left to the phone. */
    const change = (next: (box: Box) => Box) => {
      latest.current = next(latest.current)
      setBox(latest.current)
    }
    return {
      now: () => latest.current,
      change,
      /** The app's own change, with the caret where the box says. */
      put(next: (box: Box) => Box) {
        change(next)
        setMoved(n => n + 1)
      },
      onText: (text: string) => change(now => typed(now, text, echo)),
      onSelection: (selection: Selection) => change(now => selected(now, selection)),
    }
  }, [echo])
  return { box, input, ...acts }
}
export type BoxState = ReturnType<typeof useBox>
