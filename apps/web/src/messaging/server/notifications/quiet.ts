/** Quiet hours: every day from `start` up to `end`, on the person's own clock. */

export interface Quiet {
  start: string
  end: string
  timeZone: string
}

export function isQuietAt({ start, end, timeZone }: Quiet, at: Date): boolean {
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(at)
  return start < end ? time >= start && time < end : time >= start || time < end
}
