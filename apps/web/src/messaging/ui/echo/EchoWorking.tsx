import {
  BoltIcon,
  ChatBubbleLeftRightIcon,
  CogIcon,
  CpuChipIcon,
  LightBulbIcon,
  MagnifyingGlassIcon,
  MapIcon,
  MegaphoneIcon,
  MusicalNoteIcon,
  PuzzlePieceIcon,
  RadioIcon,
  RocketLaunchIcon,
  SignalIcon,
  WrenchScrewdriverIcon,
} from '@heroicons/react/24/outline'
import { ECHO_WORKING } from '@rocketflare/shared/messages/words'
import { type ComponentType, type SVGProps, useEffect, useState } from 'react'

/** What Echo says of itself while it works. None claims a thing it may not be doing: the steps below say that. */
export const WORKING_LINES: readonly {
  words: string
  icon: ComponentType<SVGProps<SVGSVGElement>>
}[] = [
  { words: 'Beep boop. On it…', icon: BoltIcon },
  { words: 'Warming up my circuits…', icon: CpuChipIcon },
  { words: 'Pinging… ping… ping…', icon: SignalIcon },
  { words: 'Spinning up the thinking cogs…', icon: CogIcon },
  { words: 'Tuning my antennae…', icon: RadioIcon },
  { words: 'Shouting into the canyon…', icon: MegaphoneIcon },
  { words: 'Listening for the echo… echo…', icon: ChatBubbleLeftRightIcon },
  { words: 'Shining a torch into dark corners…', icon: MagnifyingGlassIcon },
  { words: 'Joining the dots…', icon: PuzzlePieceIcon },
  { words: 'Tightening a loose bolt…', icon: WrenchScrewdriverIcon },
  { words: 'Recalculating route…', icon: MapIcon },
  { words: 'Humming in binary…', icon: MusicalNoteIcon },
  { words: 'Engaging boosters…', icon: RocketLaunchIcon },
  { words: 'A bulb is flickering…', icon: LightBulbIcon },
]
export const WORKING_LINE_MS = 3500

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

/**
 * Echo at work: a new line and icon every few seconds. Each question starts somewhere else in the
 * list. A screen reader is told once, in plain words, and somebody
 * who asked for less motion gets one line that stays.
 */
export function EchoWorking({ messageId }: { messageId: string }) {
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    if (still()) return
    const timer = setInterval(() => setTurn(n => n + 1), WORKING_LINE_MS)
    return () => clearInterval(timer)
  }, [])
  const start = Number.parseInt(messageId.slice(-4), 16) || 0
  const line = WORKING_LINES[
    (start + turn) % WORKING_LINES.length
  ] as (typeof WORKING_LINES)[number]
  const Icon = line.icon
  return (
    <p className="pl-9 text-muted text-sm">
      <span className="sr-only">{ECHO_WORKING}</span>
      <span key={turn} aria-hidden="true" className="echo-step flex items-center gap-2">
        <Icon className="size-4 shrink-0 text-primary motion-safe:animate-pulse" />
        {line.words}
      </span>
    </p>
  )
}
