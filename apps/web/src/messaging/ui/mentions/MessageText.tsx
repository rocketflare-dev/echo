import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import {
  type Block,
  type Inline,
  labelOf,
  type Mark,
  type Mention,
  parseMessage,
} from '@rocketflare/shared/messages/format'
import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router'
import { channelPath } from '../channels/channel-link'
import { EmojiText } from '../custom-emoji/EmojiImage'
import { PersonButton } from '../people/PersonButton'

const TAG: Record<Mark, 'strong' | 'em' | 's' | 'code'> = {
  bold: 'strong',
  italic: 'em',
  strike: 's',
  code: 'code',
}

const CHANNEL = 'mention rounded px-1 font-medium'

/**
 * A message as it was formatted, each mention and link to a channel a chip; mine and `@channel` stand out. `links` makes web
 * addresses open in a new tab and a mention open the person's profile: leave it out where the text is
 * already inside a link, and lists and quotes stay lines of text there. Goes in an element that keeps line breaks.
 */
export function MessageText({
  body,
  mentions,
  links = false,
}: {
  body: string
  mentions: readonly Named[]
  links?: boolean
}) {
  const { user } = useAuth()
  const label = labelOf(mentions)

  const chip = (mention: Mention) => {
    const forMe =
      mention.kind === 'channel' || (mention.kind === 'person' && mention.userId === user?.id)
    // Only the workspace's people come with a name: someone who has left has no profile either.
    const known = mention.kind === 'person' && mentions.some(one => one.id === mention.userId)
    return (
      <PersonButton
        userId={links && known ? mention.userId : null}
        data-mention={forMe ? 'me' : 'other'}
        className={`mention rounded px-1 ${forMe ? 'font-semibold' : 'font-medium'}`}
      >
        {label(mention)}
      </PersonButton>
    )
  }

  const inline = (content: readonly Inline[]): ReactNode =>
    content.map((part, i) => {
      // The workspace's own emoji are drawn in ordinary words: not in code, a link's words or an address.
      let words: ReactNode =
        part.kind !== 'text' ? (
          chip(part)
        ) : part.href || part.marks.includes('code') ? (
          part.text
        ) : (
          <EmojiText text={part.text} />
        )
      const channel = part.kind === 'text' && part.named && channelPath(part.text, part.href)
      if (channel)
        words = links ? (
          <Link to={channel} className={CHANNEL}>
            {words}
          </Link>
        ) : (
          <span className={CHANNEL}>{words}</span>
        )
      else if (links && part.kind === 'text' && part.href)
        words = (
          <a
            href={part.href}
            target="_blank"
            rel="noopener noreferrer"
            // Where words of its own lead is not said by them.
            title={part.named ? part.href : undefined}
            className={`text-link underline-offset-2 hover:underline ${part.named ? 'break-words underline' : 'break-all'}`}
          >
            {part.text}
          </a>
        )
      for (const mark of [...part.marks].reverse()) {
        const Tag = TAG[mark]
        words = <Tag>{words}</Tag>
      }
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
      return <Fragment key={i}>{words}</Fragment>
    })

  const items = (all: readonly Inline[][]) =>
    all.map((item, i) => (
      // biome-ignore lint/suspicious/noArrayIndexKey: as above
      <li key={i}>{inline(item)}</li>
    ))

  /** As a line of text. */
  const flat = (block: Block): ReactNode => {
    switch (block.kind) {
      case 'line':
        return inline(block.content)
      case 'code':
        return <code>{sayCode(block.text, label)}</code>
      case 'quote':
        return lines(block.lines.map(line => inline(line)))
      case 'bullets':
        return lines(block.items.map(item => ['• ', inline(item)]))
      case 'numbers':
        return lines(block.items.map((item, i) => [`${block.start + i}. `, inline(item)]))
    }
  }

  const drawn = (block: Block): ReactNode => {
    switch (block.kind) {
      case 'code':
        return (
          <pre>
            <code>{sayCode(block.text, label)}</code>
          </pre>
        )
      case 'quote':
        return <blockquote>{lines(block.lines.map(line => inline(line)))}</blockquote>
      case 'bullets':
        return <ul>{items(block.items)}</ul>
      case 'numbers':
        return <ol start={block.start}>{items(block.items)}</ol>
      default:
        return flat(block)
    }
  }

  const blocks = parseMessage(body)
  if (!links) return lines(blocks.map(flat))
  // A line break only between two lines: a list or a quote makes its own.
  return blocks.map((block, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: as above
    <Fragment key={i}>
      {block.kind === 'line' && blocks[i - 1]?.kind === 'line' && '\n'}
      {drawn(block)}
    </Fragment>
  ))
}

const lines = (all: readonly ReactNode[]): ReactNode =>
  all.map((line, i) => (
    // biome-ignore lint/suspicious/noArrayIndexKey: as above
    <Fragment key={i}>
      {i > 0 && '\n'}
      {line}
    </Fragment>
  ))

/** A mention among code is only its name. */
const sayCode = (text: string, label: (mention: Mention) => string) =>
  splitMentions(text)
    .map(part => (part.kind === 'text' ? part.text : label(part)))
    .join('')
