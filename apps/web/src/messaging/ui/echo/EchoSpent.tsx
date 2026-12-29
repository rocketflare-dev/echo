import type { Spent } from '@rocketflare/shared/at-echo/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { spentWords } from '@rocketflare/shared/messages/words'
import { useEffect, useRef, useState } from 'react'
import { useSpentSoFar } from './steps'

const COUNT_MS = 1500
const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/** Races up to each new amount, as a money counter does. One that was there from the start is simply shown. */
function useCounted(to: Spent | null): Spent | null {
  const [shown, setShown] = useState(to)
  const at = useRef(to)
  const tokens = to?.tokens ?? 0
  const cost = to?.costMicrocents ?? null
  useEffect(() => {
    const show = (next: Spent) => {
      at.current = next
      setShown(next)
    }
    const from = { tokens: at.current?.tokens ?? 0, cost: at.current?.costMicrocents ?? 0 }
    if (!tokens || (from.tokens === tokens && from.cost === (cost ?? 0))) return
    if (still()) return show({ tokens, costMicrocents: cost })
    const started = performance.now()
    let frame = requestAnimationFrame(function count(now) {
      const part = Math.min(1, Math.max(0, now - started) / COUNT_MS)
      // Quick at first, and slowing to the true amount.
      const gone = 1 - (1 - part) ** 3
      const between = (a: number, b: number) => Math.round(a + (b - a) * gone)
      show({
        tokens: between(from.tokens, tokens),
        costMicrocents: cost === null ? null : between(from.cost, cost),
      })
      if (part < 1) frame = requestAnimationFrame(count)
    })
    return () => cancelAnimationFrame(frame)
  }, [tokens, cost])
  return shown
}

/** What the answer cost, at the right of Echo's name. The person who asked sees it grow while Echo works. */
export function EchoSpent({ message }: { message: Pick<Message, 'id' | 'echo'> }) {
  const soFar = useSpentSoFar(message.id)
  const spent = message.echo?.spent ?? soFar
  const shown = useCounted(spent)
  const counting =
    shown?.tokens !== spent?.tokens || shown?.costMicrocents !== spent?.costMicrocents
  // Every digit while it runs, and the short form once it is there.
  const words = spentWords(shown, counting)
  if (!words) return null
  return (
    <span
      className={`ml-auto whitespace-nowrap text-xs tabular-nums transition-colors duration-500 ${counting ? 'font-medium text-primary' : 'text-muted'}`}
      title={`${spent?.tokens.toLocaleString()} tokens`}
    >
      {words}
    </span>
  )
}
