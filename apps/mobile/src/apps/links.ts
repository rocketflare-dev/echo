/** What a phone makes of a card's parts. Pure. */
import type { MessageCard } from '@rocketflare/shared/cards/index'
import { leadsTo, opens } from '@rocketflare/shared/cards/shown'

/** Where they lead, each once: for a screen reader, which stops at the card and at nothing in it. */
export function linksOf(card: MessageCard): { label: string; url: string }[] {
  const { source, fields, actions } = card
  const all = [
    { label: source?.name, url: source?.url },
    ...fields.map(({ name, value, url }) => ({ label: `${name}: ${value}`, url })),
    ...actions,
  ]
  const seen = new Set([leadsTo(card)])
  return all.flatMap(({ label, url: address }) => {
    const url = opens(address)
    if (!label || !url || seen.has(url)) return []
    seen.add(url)
    return [{ label: `Open ${label}`, url }]
  })
}

/** What takes a line of its own beside an icon. */
const LONG = 24

/** The short ones first, which share a line where the screen is this narrow. */
export const shortFirst = (fields: MessageCard['fields']): MessageCard['fields'] => [
  ...fields.filter(({ value }) => value.length < LONG),
  ...fields.filter(({ value }) => value.length >= LONG),
]
