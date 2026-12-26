/** The box that is written in. It holds its own text: the app asks for it, and puts things in it. */
import { bodyOf, EMOJI_INDICATOR, htmlOf, namesIn } from '@rocketflare/shared/messages/html'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { EnrichedTextInputInstance, OnChangeStateEvent } from 'react-native-enriched-html'
import { type Draft, EMPTY_DRAFT, type Query } from './box'

/** After the last letter: reading the whole box at each one would slow the typing. */
const READ_AFTER_MS = 250

export function useBox(first: Draft, echo: boolean) {
  const input = useRef<EnrichedTextInputInstance>(null)
  const [html] = useState(() => (first.body ? htmlOf(first.body, first.mentions) : undefined))
  /** What was in it a moment ago. */
  const [draft, setDraft] = useState(first)
  const [empty, setEmpty] = useState(!first.body.trim())
  const [query, setQuery] = useState<Query | null>(null)
  const [style, setStyle] = useState<OnChangeStateEvent | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  /** Counts what the app put in it: a reading from before that is of no use. */
  const turn = useRef(0)
  useEffect(
    () => () => {
      turn.current++
      clearTimeout(timer.current)
    },
    []
  )

  const acts = useMemo(() => {
    /** As it is now, whatever was drawn. */
    const read = async (): Promise<Draft> => {
      const html = (await input.current?.getHTML()) ?? ''
      return { body: bodyOf(html, echo), mentions: namesIn(html) }
    }
    const put = (next: Draft) => {
      turn.current++
      clearTimeout(timer.current)
      input.current?.setValue(next.body ? htmlOf(next.body, next.mentions) : '')
      setDraft(next)
      setEmpty(!next.body.trim())
      setQuery(null)
    }
    const changed = () => {
      clearTimeout(timer.current)
      const mine = turn.current
      timer.current = setTimeout(() => {
        void read()
          .then(now => mine === turn.current && setDraft(now))
          .catch(() => {})
      }, READ_AFTER_MS)
    }
    return {
      read,
      put,
      clear: () => put(EMPTY_DRAFT),
      onText(text: string) {
        // An empty item holds a character that nobody sees.
        setEmpty(!text.replace(/\u200b/g, '').trim())
        changed()
      },
      onStyle(next: OnChangeStateEvent) {
        setStyle(next)
        changed()
      },
      onQuery: (indicator: string, q: string) => setQuery({ indicator, q }),
      onQueryEnd: () => setQuery(null),
      mention: (target: string, label: string) =>
        input.current?.setMention('@', `@${label}`, { id: target }),
      emoji: (emoji: string) => input.current?.setMention(EMOJI_INDICATOR, emoji, { id: 'emoji' }),
    }
  }, [echo])
  return useMemo(
    () => ({ input, html, draft, empty, query, style, ...acts }),
    [html, draft, empty, query, style, acts]
  )
}
export type BoxState = ReturnType<typeof useBox>
