/**
 * What another domain shows under a message for the links in it (extension `messages.link-cards`: a component
 * given `links`). It asks as the reader, so nothing of a card is in the message or sent with it. Under an app's card
 * it gets the link of that card alone, and the `card`: most have nothing to add to one.
 */
import { useUiExtensions } from '@rocketflare/kit-sdk/ui-kit'
import type { Card } from '@rocketflare/shared/cards/index'
import { leadsTo } from '@rocketflare/shared/cards/shown'
import { linksOf } from '@rocketflare/shared/messages/format'
import { type ComponentType, useMemo } from 'react'

export type LinkCardsOf = ComponentType<{ links: readonly string[]; card?: Card }>

export function LinkCards({ body, card }: { body: string; card?: Card }) {
  const links = useMemo(() => {
    if (!card) return linksOf(body)
    const link = leadsTo(card)
    return link ? [link] : []
  }, [body, card])
  const cards = useUiExtensions('messages.link-cards') as readonly LinkCardsOf[]
  if (!links.length) return null
  // biome-ignore lint/suspicious/noArrayIndexKey: one assembly for the app's life, so their order never changes
  return cards.map((Cards, i) => <Cards key={i} links={links} card={card} />)
}
