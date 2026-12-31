/**
 * What another domain shows under a message for the links in it (extension `messages.link-cards`: a component
 * given `links`). It asks as the reader, so nothing of a card is in the message or sent with it.
 */
import { useUiExtensions } from '@rocketflare/kit-sdk/ui-kit'
import { linksOf } from '@rocketflare/shared/messages/format'
import { type ComponentType, useMemo } from 'react'

export type LinkCardsOf = ComponentType<{ links: readonly string[] }>

export function LinkCards({ body }: { body: string }) {
  const links = useMemo(() => linksOf(body), [body])
  const cards = useUiExtensions('messages.link-cards') as readonly LinkCardsOf[]
  if (!links.length) return null
  // biome-ignore lint/suspicious/noArrayIndexKey: one assembly for the app's life, so their order never changes
  return cards.map((Cards, i) => <Cards key={i} links={links} />)
}
