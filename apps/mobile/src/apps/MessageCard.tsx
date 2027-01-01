/**
 * A card, drawn in place of a message's `body` (`@rocketflare/shared/cards`), as the web draws it. Only `above` and
 * `text` read marks. A tap anywhere opens what it is about.
 */
import { openLink, useColors, useMobile } from '@rocketflare/plugin-mobile/native'
import type { MessageCard as Card } from '@rocketflare/shared/cards/index'
import { iconOf, leadsTo, opens } from '@rocketflare/shared/cards/shown'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { plainText } from '@rocketflare/shared/messages/format'
import { Pressable, Text, View } from 'react-native'
import { MENU, MessageText } from '../conversation/MessageText'
import { aloud } from '../conversation/spoken'
import { PersonPhoto } from '../files/PersonPhoto'
import { LINK, TONE } from '../theme'
import { CardIcon } from './CardIcon'
import { linksOf, shortFirst } from './links'

const SMALL = { fontSize: 13, lineHeight: 19 } as const
/** The icon and the status stand on the first line. */
const FIRST = 21
const ICON = 18

export function MessageCard({
  card,
  mentions,
  who,
  said,
  picture,
  onMenu,
}: {
  card: Card
  mentions: readonly Named[]
  /** Who posted it, and when: said first. */
  who: string
  /** What a screen reader says of the card itself. */
  said: string
  /** The app's own, shown where the card has a status that no icon stands for. */
  picture?: string | null
  onMenu?: () => void
}) {
  const c = useColors()
  const { config } = useMobile()
  const { above, source, title, status, text, fields, actions } = card
  const url = leadsTo(card)
  const icon = iconOf(card)
  const ink = (status && TONE[status.tone]) || c.muted
  const open = (to: string) => openLink(to, config)
  const links = linksOf(card)

  /** A part with a link of its own, which is not the card's. */
  const out = (words: string, to: string | undefined) => {
    const address = opens(to)
    if (!address) return words
    return (
      <Text onPress={() => open(address)} onLongPress={onMenu}>
        {words}
      </Text>
    )
  }

  return (
    <>
      {above ? (
        <MessageText
          body={above}
          mentions={mentions}
          color={c.text}
          said={who + aloud(plainText(above, mentions))}
          before={who}
          onMenu={onMenu}
        />
      ) : null}
      <Pressable
        accessible
        accessibilityRole={url ? 'link' : undefined}
        accessibilityLabel={above ? said : who + said}
        accessibilityActions={[
          ...links.map(({ label }, i) => ({ name: `link-${i}`, label })),
          ...(onMenu ? MENU : []),
        ]}
        onAccessibilityAction={({ nativeEvent: { actionName } }) => {
          const link = links[Number(actionName.replace('link-', ''))]
          if (link) open(link.url)
          else onMenu?.()
        }}
        onPress={url ? () => open(url) : undefined}
        onLongPress={onMenu}
        android_ripple={url ? { color: '#00000014' } : undefined}
        style={{
          marginTop: 4,
          flexDirection: 'row',
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 6,
          borderWidth: 1,
          borderRadius: 10,
          borderColor: c.line,
          backgroundColor: c.surface,
          overflow: 'hidden',
        }}
      >
        {icon || (title && status) ? (
          // Without a picture the place is kept, so that titles line up with the cards around it.
          <View style={{ width: ICON, height: FIRST, justifyContent: 'center' }}>
            {icon ? (
              <CardIcon name={icon} size={ICON} color={ink} />
            ) : picture ? (
              <PersonPhoto
                key={picture}
                url={picture}
                style={{ width: ICON, height: ICON, borderRadius: 3 }}
                otherwise={null}
              />
            ) : null}
          </View>
        ) : null}
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}>
              {source ? (
                <Text style={{ ...SMALL, lineHeight: FIRST, fontWeight: '500', color: c.muted }}>
                  {out(source.name, source.url)}
                </Text>
              ) : null}
              {title ? (
                <Text style={{ fontSize: 15, lineHeight: FIRST, fontWeight: '600', color: c.text }}>
                  {title}
                </Text>
              ) : null}
              {!source && !title && text ? <Said text={text} {...{ mentions, onMenu }} /> : null}
            </View>
            {status ? (
              <Text
                style={{
                  ...SMALL,
                  lineHeight: FIRST,
                  maxWidth: '45%',
                  fontWeight: '600',
                  color: ink,
                }}
              >
                {status.label}
              </Text>
            ) : null}
          </View>
          {(source || title) && text ? <Said text={text} {...{ mentions, onMenu }} /> : null}
          {fields.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 2 }}>
              {shortFirst(fields).map(({ name, value, icon, url }, i) => (
                <View
                  // biome-ignore lint/suspicious/noArrayIndexKey: two fields may say the same
                  key={i}
                  style={{ maxWidth: '100%', flexDirection: 'row', gap: 4 }}
                >
                  {icon ? (
                    <View style={{ height: SMALL.lineHeight, justifyContent: 'center' }}>
                      <CardIcon name={icon} size={14} color={c.muted} />
                    </View>
                  ) : (
                    <Text style={{ ...SMALL, color: c.muted }}>{name}</Text>
                  )}
                  <Text
                    style={{
                      ...SMALL,
                      flexShrink: 1,
                      fontWeight: icon ? '400' : '500',
                      fontVariant: ['tabular-nums'],
                      color: icon ? c.muted : c.text,
                    }}
                  >
                    {out(value, url)}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {actions.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16 }}>
              {actions.map(({ label, url }, i) => {
                const to = opens(url)
                return to ? (
                  <Pressable
                    // biome-ignore lint/suspicious/noArrayIndexKey: as above
                    key={i}
                    hitSlop={{ top: 6, bottom: 6, left: 8, right: 8 }}
                    onPress={() => open(to)}
                    onLongPress={onMenu}
                    style={{ minHeight: 32, justifyContent: 'center' }}
                  >
                    <Text style={{ ...SMALL, fontWeight: '600', color: LINK }}>{label}</Text>
                  </Pressable>
                ) : null
              })}
            </View>
          ) : null}
        </View>
      </Pressable>
    </>
  )
}

/** Said with the card. */
function Said({
  text,
  mentions,
  onMenu,
}: {
  text: string
  mentions: readonly Named[]
  onMenu?: () => void
}) {
  return (
    <MessageText
      small
      body={text}
      mentions={mentions}
      color={useColors().text}
      said=""
      onMenu={onMenu}
    />
  )
}
