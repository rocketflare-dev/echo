/** A message cut into what is drawn by itself: words, which keep their line breaks, and what stands apart. Pure. */
import { splitMentions } from '@rocketflare/shared/mentions/index'
import {
  type Block,
  type Inline,
  type Mention,
  mentionOf,
  parseMessage,
} from '@rocketflare/shared/messages/format'
import { splitLinks } from '@rocketflare/shared/messages/links'

export type Piece = { kind: 'words'; lines: Inline[][] } | Exclude<Block, { kind: 'line' }>

/** `plain`: any marks are shown as they are, as in Echo's answers. */
export function piecesOf(body: string, plain = false): Piece[] {
  if (plain)
    return [
      {
        kind: 'words',
        lines: [
          splitMentions(body).flatMap((part): Inline[] =>
            part.kind === 'text'
              ? splitLinks(part.text).map(one => ({ kind: 'text', ...one, marks: [] }))
              : [{ ...part, marks: [] }]
          ),
        ],
      },
    ]
  const pieces: Piece[] = []
  for (const block of parseMessage(body)) {
    const last = pieces.at(-1)
    if (block.kind !== 'line') pieces.push(block)
    else if (last?.kind === 'words') last.lines.push(block.content)
    else pieces.push({ kind: 'words', lines: [block.content] })
  }
  // An empty line before a list, a quote or code is no line of its own, as on the web.
  return pieces.flatMap((piece, i): Piece[] => {
    if (piece.kind !== 'words' || i === pieces.length - 1 || piece.lines.at(-1)?.length)
      return [piece]
    const lines = piece.lines.slice(0, -1)
    return lines.length ? [{ ...piece, lines }] : []
  })
}

type Label = (mention: Mention) => string

/** A mention among code is only its name. */
export const codeSays = (text: string, label: Label) =>
  splitMentions(text)
    .map(part => (part.kind === 'text' ? part.text : label(part)))
    .join('')

/** What a screen reader says of it. */
export function pieceSays(piece: Piece, label: Label): string {
  const say = (content: readonly Inline[]) =>
    content.map(part => (part.kind === 'text' ? part.text : label(mentionOf(part)))).join('')
  switch (piece.kind) {
    case 'words':
    case 'quote':
      return piece.lines.map(say).join('\n')
    case 'code':
      return codeSays(piece.text, label)
    default:
      return piece.items.map(say).join('\n')
  }
}
