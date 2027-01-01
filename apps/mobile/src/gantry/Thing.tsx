/** What is behind one link, read as this reader while it is on the screen, and what came of a press. */
import { ApiError, useColors, useMobile } from '@rocketflare/plugin-mobile/native'
import type { Card } from '@rocketflare/shared/cards/index'
import { GANTRY_READ_ONLY } from '@rocketflare/shared/gantry/index'
import type { GantryAct } from '@rocketflare/shared/gantry/offer'
import { problemWords, underCard } from '@rocketflare/shared/gantry/words'
import { useMemo, useState } from 'react'
import { Text, View } from 'react-native'
import { SmallButton } from '../conversation/SmallButton'
import { Offered } from './Offered'
import { OpenIn } from './OpenIn'
import { Said } from './Said'
import { useConnect } from './useConnect'
import { useAct, useThing } from './useGantry'

/** What came of a press. `link`: to the task it began. */
interface Outcome {
  words: string
  link?: string | null
  /** The code of what went wrong. */
  problem?: string
}
const problemOf = (error: Error): Outcome => {
  const code = error instanceof ApiError ? error.code : undefined
  return { words: problemWords(code, error.message), problem: code ?? 'unknown' }
}

/** Does `act`, and says `done` in place. `then` is told once it was done. */
export type Press = (act: GantryAct, done: string, then?: () => void) => void

export function Thing({ url, card, onScreen }: { url: string; card?: Card; onScreen: boolean }) {
  const c = useColors()
  const { offline } = useMobile()
  const changes = useMemo(() => JSON.stringify(card), [card])
  const { data: thing, isPending } = useThing(url, { onScreen, changes })
  const { start, busy } = useAct(url)
  const [outcome, setOutcome] = useState<Outcome>()

  const press: Press = (act, done, then) => {
    const started = start(act, {
      onSuccess: ({ taskUrl }) => {
        setOutcome({ words: done, link: taskUrl })
        then?.()
      },
      onError: error => setOutcome(problemOf(error)),
    })
    if (started) setOutcome(undefined)
  }
  const shows = thing ? (card ? underCard(card, thing) : 'all') : 'nothing'
  // A row of buttons is likely to come: its place is held, so that messages stay where they are.
  if (isPending && !offline && (!card || card.waiting))
    return (
      <View
        accessible
        accessibilityLabel="Asking Gantry"
        style={{
          marginTop: 6,
          height: 44,
          width: 220,
          maxWidth: '100%',
          borderRadius: 10,
          backgroundColor: c.background,
        }}
      />
    )
  return (
    <>
      {thing && shows !== 'nothing' ? (
        <View
          style={
            shows === 'all' && {
              marginTop: 6,
              padding: 12,
              borderRadius: 10,
              backgroundColor: c.background,
            }
          }
        >
          {shows === 'all' ? <Said thing={thing} /> : null}
          {/* What was begun from here is not begun again. */}
          {outcome?.link ? null : (
            <Offered
              key={thing.kind === 'task' ? thing.stop?.id : undefined}
              thing={thing}
              busy={busy || offline}
              problem={outcome?.problem && outcome.words}
              press={press}
            />
          )}
        </View>
      ) : null}
      {outcome ? <Result outcome={outcome} /> : null}
    </>
  )
}

function Result({ outcome: { words, link, problem } }: { outcome: Outcome }) {
  const c = useColors()
  const connect = useConnect()
  return (
    <View style={{ alignItems: 'flex-start', paddingTop: 4, gap: 4 }}>
      <Text
        accessibilityLiveRegion="polite"
        style={{ fontSize: 14, lineHeight: 20, color: problem ? c.danger : c.muted }}
      >
        {words}
      </Text>
      {link ? <OpenIn label="Follow it in Gantry" url={link} /> : null}
      {problem === GANTRY_READ_ONLY ? (
        <SmallButton label="Connect again" onPress={connect} />
      ) : null}
    </View>
  )
}
