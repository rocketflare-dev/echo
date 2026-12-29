/** The times a status may end at, as the person choosing sees the day. */
export const ENDS = [
  ['never', "Don't clear"],
  ['30m', '30 minutes'],
  ['1h', '1 hour'],
  ['4h', '4 hours'],
  ['today', 'Today'],
  ['week', 'This week'],
  ['at', 'Choose a date and time'],
] as const
export type Ends = (typeof ENDS)[number][0]

export const SUGGESTED: readonly { emoji: string; text: string; ends: Ends }[] = [
  { emoji: '🗓️', text: 'In a meeting', ends: '1h' },
  { emoji: '🚌', text: 'Commuting', ends: '30m' },
  { emoji: '🤒', text: 'Out sick', ends: 'today' },
  { emoji: '🌴', text: 'On holiday', ends: 'never' },
  { emoji: '🏡', text: 'Working remotely', ends: 'today' },
]

const MINUTE = 60_000

/** `at`: what the date field holds, in local time. `undefined`: it holds no date. */
export function endOf(ends: Ends, at: string, now = new Date()): Date | null | undefined {
  const midnight = (days: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + days)
  switch (ends) {
    case 'never':
      return null
    case '30m':
      return new Date(now.getTime() + 30 * MINUTE)
    case '1h':
      return new Date(now.getTime() + 60 * MINUTE)
    case '4h':
      return new Date(now.getTime() + 240 * MINUTE)
    case 'today':
      return midnight(1)
    // Weeks end with Sunday.
    case 'week':
      return midnight(((7 - now.getDay()) % 7) + 1)
    case 'at': {
      const chosen = new Date(at)
      return Number.isNaN(chosen.getTime()) ? undefined : chosen
    }
  }
}

/** A date as a `datetime-local` field holds it. */
export function localValue(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`
}
