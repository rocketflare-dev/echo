/**
 * The message a link or a search result points at, in a conversation that may already be open: it is
 * loaded if it is far away, scrolled to, marked for a moment and said to a screen reader. Choosing
 * the same result again is a new visit (the location's `key`), so it does all of that again.
 */
import type { Message } from '@rocketflare/shared/messages/index'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'
import { plainText } from '../mentions/draft'
import { authorName } from '../messages/components/MessageRow'

export const MARK_MS = 4000

/** Its text, or the names of its files when it has none. */
const said = (message: Message) =>
  plainText(message.body, message.mentions).slice(0, 200) ||
  message.files.map(file => file.name).join(', ')

export function useLinkedMessage({
  target,
  messages,
  loaded,
  loadAt,
  toTarget,
}: {
  target: number | undefined
  messages: Message[]
  loaded: boolean
  loadAt: (param: { around: number }) => Promise<unknown>
  toTarget: () => void
}) {
  const { key } = useLocation()
  const visit = target === undefined ? null : `${key}:${target}`
  const found = target === undefined ? undefined : messages.find(m => m.seq === target)
  const present = found !== undefined
  const [faded, setFaded] = useState<string | null>(null)
  /** Set during render, so the list's first landing already finds the row. */
  const mark = visit && faded !== visit ? target : undefined

  // The first visit is landed on by the list itself; later ones are gone to from here.
  const seen = useRef(visit)
  const pending = useRef<string | null>(null)
  useEffect(() => {
    if (!loaded || visit === seen.current) return
    seen.current = visit
    pending.current = visit
    if (target !== undefined && !present) void loadAt({ around: target })
  }, [loaded, visit, target, present, loadAt])
  // Once the row is on the page, which after a load is a later render.
  useEffect(() => {
    if (!present || pending.current === null || pending.current !== visit) return
    pending.current = null
    requestAnimationFrame(toTarget)
  })

  useEffect(() => {
    if (!visit || !present) return
    const timer = setTimeout(() => setFaded(visit), MARK_MS)
    return () => clearTimeout(timer)
  }, [visit, present])

  const announcement =
    mark !== undefined && found
      ? found.deletedAt
        ? 'Linked message: deleted'
        : `Linked message from ${authorName(found.author)}: ${said(found)}`
      : ''
  return { mark, visit, announcement }
}
