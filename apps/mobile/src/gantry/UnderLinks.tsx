/**
 * Under a message, for the pages of Gantry it links to, or for the page of a card Gantry posted: what is there, and
 * what this reader may do about it (docs/app/gantry.md). For anybody else the message stays as it is.
 */
import { useColors } from '@rocketflare/plugin-mobile/native'
import { leadsTo } from '@rocketflare/shared/cards/shown'
import { gantryPages } from '@rocketflare/shared/gantry/index'
import { linksOf } from '@rocketflare/shared/messages/format'
import type { Message } from '@rocketflare/shared/messages/index'
import { useMemo } from 'react'
import { Pressable, Text, View } from 'react-native'
import { useOnScreen } from '../conversation/on-screen'
import { SymbolView } from '../symbol'
import { LINK } from '../theme'
import { useOfferAway } from './away'
import { Thing } from './Thing'
import { useConnect } from './useConnect'
import { useGantry } from './useGantry'

export function UnderLinks({ message: { id, body, card } }: { message: Message }) {
  const links = useMemo(() => {
    if (!card) return linksOf(body)
    const link = leadsTo(card)
    return link ? [link] : []
  }, [body, card])
  return links.length ? <Under messageId={id} links={links} card={card} /> : null
}

function Under({
  messageId,
  links,
  card,
}: {
  messageId: string
  links: readonly string[]
  card: Message['card']
}) {
  const onScreen = useOnScreen(messageId)
  const gantry = useGantry(onScreen)
  if (!gantry || gantry.state === 'off') return null
  const urls = gantryPages(links, gantry.address)
  if (!urls.length) return null
  if (gantry.state === 'connected')
    return urls.map(url => <Thing key={url} url={url} card={card} onScreen={onScreen} />)
  // A card that is settled asks nothing of anybody.
  return card && !card.waiting ? null : <ConnectLine again={gantry.state === 'reconnect'} />
}

/** For someone whose workspace has Gantry and who has not connected theirs, until they put it away. */
function ConnectLine({ again }: { again: boolean }) {
  const c = useColors()
  const [away, putAway] = useOfferAway()
  const connect = useConnect()
  if (away) return null
  const words = again ? 'Reconnect Gantry' : 'Connect Gantry'
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${words} to answer here`}
        onPress={connect}
        style={{ minHeight: 44, flexShrink: 1, justifyContent: 'center' }}
      >
        <Text style={{ fontSize: 14, color: c.muted }}>
          <Text style={{ fontWeight: '600', color: LINK }}>{words}</Text> to answer here
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Do not offer this again"
        onPress={putAway}
        android_ripple={{ color: '#00000014', borderless: true }}
        style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      >
        <SymbolView name={{ android: 'close', ios: 'xmark' }} size={18} tintColor={c.muted} />
      </Pressable>
    </View>
  )
}
