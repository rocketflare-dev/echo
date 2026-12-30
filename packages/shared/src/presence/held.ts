/** Who is active and what they say, as the web app and the phone app hold it: by their own clock. Pure. */
import type { OwnPresence, PersonPresence, Presence, Status } from './index'

interface Shown {
  /** By this browser's clock. 0: away. */
  activeUntil: number
  status: Status | null
}
export interface HeldPresence {
  mine: OwnPresence
  people: Record<string, Shown>
}

const shownOf = ({ activeFor, status }: PersonPresence): Shown => ({
  activeUntil: activeFor && Date.now() + activeFor,
  status,
})

export const heldOf = ({ mine, items }: Presence): HeldPresence => ({
  mine,
  people: Object.fromEntries(items.map(one => [one.userId, shownOf(one)])),
})

/** One person's, as a nudge says it. */
export const withPerson = (held: HeldPresence, person: PersonPresence): HeldPresence => ({
  ...held,
  people: { ...held.people, [person.userId]: shownOf(person) },
})

/** What is over by `now` is taken out: `null` when nothing is. */
export function withoutEnded(held: HeldPresence, now: number): HeldPresence | null {
  const over = (status: Status | null) => Boolean(status?.until && status.until.getTime() <= now)
  let changed = over(held.mine.status)
  const people = Object.fromEntries(
    Object.entries(held.people).map(([id, one]) => {
      const away = one.activeUntil > 0 && one.activeUntil <= now
      if (!away && !over(one.status)) return [id, one]
      changed = true
      return [
        id,
        { activeUntil: away ? 0 : one.activeUntil, status: over(one.status) ? null : one.status },
      ]
    })
  )
  if (!changed) return null
  return { mine: over(held.mine.status) ? { ...held.mine, status: null } : held.mine, people }
}

/** When the next of it ends. */
export const nextEnd = ({ mine, people }: HeldPresence): number =>
  Math.min(
    mine.status?.until?.getTime() ?? Number.POSITIVE_INFINITY,
    ...Object.values(people).flatMap(one => [
      one.activeUntil || Number.POSITIVE_INFINITY,
      one.status?.until?.getTime() ?? Number.POSITIVE_INFINITY,
    ])
  )
