/** What a card shows that it does not say itself, the same on the web and on a phone. Pure. */
import type { Card, CardIcon, CardTone } from './index'

/** What stands beside the title of a card that names no icon. */
const TONE_ICON: Partial<Record<CardTone, CardIcon>> = {
  good: 'check',
  warning: 'alert',
  bad: 'alert',
  info: 'clock',
  done: 'check',
}

export const iconOf = ({ icon, title, status }: Card): CardIcon | undefined =>
  icon ?? (title && status ? TONE_ICON[status.tone] : undefined)

/** Only `https` is opened, whatever was kept. */
export const opens = (url: string | undefined) => (url?.startsWith('https://') ? url : undefined)

/** Where the whole card leads. */
export const leadsTo = ({ url, actions }: Card) => opens(url ?? actions[0]?.url)
