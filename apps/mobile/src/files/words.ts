import type { MessageFile } from '@rocketflare/shared/files/index'
import type { Failure } from './shown'

const UNITS = ['KB', 'MB', 'GB'] as const

/** As the web app says it. */
export function saysSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  let value = bytes / 1024
  let unit = 0
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024
    unit += 1
  }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${UNITS[unit]}`
}

/** In a picture's place. */
export const saysMissing = (
  { name }: Pick<MessageFile, 'name'>,
  failure: Failure | 'broken',
  offline: boolean
): string => {
  if (failure === 'gone') return `${name} is no longer available`
  if (failure === 'broken') return `${name} cannot be shown`
  return offline
    ? `${name} shows when you are connected`
    : `${name} did not load. Tap to try again.`
}
