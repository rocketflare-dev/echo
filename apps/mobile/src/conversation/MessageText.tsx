import { openLink, useColors, useMobile, useSession } from '@rocketflare/plugin-mobile/native'
import { splitEmoji } from '@rocketflare/shared/custom-emoji/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { type Inline, labelOf, mentionOf } from '@rocketflare/shared/messages/format'
import { Fragment, useMemo } from 'react'
import { ScrollView, Text, type TextStyle, View } from 'react-native'
import { useOwnEmoji } from '../emoji/OwnEmojiProvider'
import { OwnPicture } from '../emoji/OwnPicture'
import { CODE, LINK, MENTION } from '../theme'
import { codeSays, type Piece, pieceSays, piecesOf } from './pieces'
import { aloud } from './spoken'

const LINE = { fontSize: 16, lineHeight: 23 } as const
/** In a card. */
const SMALL = { fontSize: 14, lineHeight: 20 } as const
/** One of the workspace's own, as tall as a standard one in such a line. */
const EMOJI = 20

/** A message as it was formatted, by the same rules as on the web: an address opens, and a mention is a name. */
export function MessageText({
  body,
  mentions,
  color,
  said,
  before = '',
  after,
  small = false,
  onMenu,
}: {
  body: string
  mentions: readonly Named[]
  color: string
  /** What a screen reader says of all of it, where it is in one part. */
  said: string
  /** What it says first where there are several: who wrote it, and when. */
  before?: string
  /** Small, behind the last word. */
  after?: string
  small?: boolean
  /** Held down. An address takes every touch on it, so it passes this one on. */
  onMenu?: () => void
}) {
  const { config } = useMobile()
  const { user } = useSession()
  const c = useColors()
  const { find } = useOwnEmoji()
  const pieces = useMemo(() => piecesOf(body), [body])
  const label = labelOf(mentions)
  const words = { ...(small ? SMALL : LINE), color }
  const note = { fontSize: 13, color: c.muted }

  const inline = (content: readonly Inline[]) =>
    content.map((part, i) => {
      const { marks } = part
      const lines = [part.kind === 'text' && part.href && 'underline']
      if (marks.includes('strike')) lines.push('line-through')
      const style: TextStyle = {
        ...(marks.includes('bold') && { fontWeight: '700' }),
        ...(marks.includes('italic') && { fontStyle: 'italic' }),
        ...(lines.some(Boolean) && {
          textDecorationLine: lines.filter(Boolean).join(' ') as TextStyle['textDecorationLine'],
        }),
        ...(marks.includes('code') && CODE.inline),
      }
      // biome-ignore-start lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
      if (part.kind !== 'text') {
        const forMe = part.kind === 'channel' || (part.kind === 'person' && part.userId === user.id)
        return (
          <Text
            key={i}
            style={{
              ...style,
              ...(forMe ? MENTION.me : MENTION.other),
              fontWeight: marks.includes('bold') ? '700' : '600',
            }}
          >
            {` ${label(mentionOf(part))} `}
          </Text>
        )
      }
      const { href, text } = part
      if (href)
        return (
          <Text
            key={i}
            accessibilityRole="link"
            style={{ ...style, color: LINK }}
            onPress={() => openLink(href, config)}
            onLongPress={onMenu}
          >
            {text}
          </Text>
        )
      // In code a name is only its letters.
      const shown = marks.includes('code')
        ? text
        : splitEmoji(text, find).map((piece, n) =>
            typeof piece === 'string' ? (
              piece
            ) : (
              <OwnPicture key={n} emoji={piece.emoji} size={EMOJI} inText />
            )
          )
      return (
        <Text key={i} style={style}>
          {shown}
        </Text>
      )
    })
  const lines = (all: readonly Inline[][]) =>
    all.map((line, i) => (
      <Fragment key={i}>
        {i > 0 && '\n'}
        {inline(line)}
      </Fragment>
    ))

  const drawn = (piece: Piece, i: number) => {
    const last = i === pieces.length - 1
    const spoken = {
      accessibilityLabel:
        pieces.length === 1 ? said : i === 0 ? before + aloud(pieceSays(piece, label)) : undefined,
      accessibilityActions: onMenu ? MENU : undefined,
      onAccessibilityAction: onMenu,
    }
    switch (piece.kind) {
      case 'words':
        return (
          <Text key={i} {...spoken} style={words}>
            {lines(piece.lines)}
            {last && after ? <Text style={note}> {after}</Text> : null}
          </Text>
        )
      case 'quote':
        return (
          <View key={i} style={{ borderLeftWidth: 3, borderColor: c.muted, paddingLeft: 10 }}>
            <Text {...spoken} style={words}>
              {lines(piece.lines)}
            </Text>
          </View>
        )
      case 'code':
        // Its lines are as long as they were written, as on the web.
        return (
          <View key={i} style={{ ...CODE.block, borderColor: c.line }}>
            <ScrollView horizontal contentContainerStyle={{ padding: 10 }}>
              <Text {...spoken} onLongPress={onMenu} style={{ ...CODE.text, color }}>
                {codeSays(piece.text, label)}
              </Text>
            </ScrollView>
          </View>
        )
      default:
        return (
          <View key={i} accessible {...spoken}>
            {piece.items.map((item, n) => (
              <View key={n} style={{ flexDirection: 'row' }}>
                <Text style={{ ...words, minWidth: 24, paddingRight: 6, textAlign: 'right' }}>
                  {piece.kind === 'numbers' ? `${piece.start + n}.` : '\u2022'}
                </Text>
                <Text style={{ ...words, flex: 1 }}>{inline(item)}</Text>
              </View>
            ))}
          </View>
        )
    }
    // biome-ignore-end lint/suspicious/noArrayIndexKey: as above
  }
  return (
    <>
      {pieces.map(drawn)}
      {after && pieces.at(-1)?.kind !== 'words' ? <Text style={note}>{after}</Text> : null}
    </>
  )
}

export const MENU = [{ name: 'longpress', label: 'Message actions' }]
