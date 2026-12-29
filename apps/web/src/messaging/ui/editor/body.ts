/** A message's body as the editor's document, and back. The marks are `@rocketflare/shared/messages/format`. */

import { emojiToken } from '@rocketflare/shared/custom-emoji/index'
import type { Named } from '@rocketflare/shared/mentions/draft'
import {
  type Block,
  type Inline,
  labelOf,
  type Mark,
  type Mention,
  parseMessage,
  writeMessage,
} from '@rocketflare/shared/messages/format'
import type { JSONContent } from '@tiptap/core'
import { LINK } from './link'
import { OWN_EMOJI } from './own-emoji'

/** What is being written. */
export interface Draft {
  body: string
  /** Who its mentions name, by a person's id, `echo` or `channel`. */
  names: Named[]
  /** Nothing in it to send: empty, or only a list's first dot. */
  blank: boolean
}

export const EMPTY_DRAFT: Draft = { body: '', names: [], blank: true }

const MARKS: readonly Mark[] = ['bold', 'italic', 'strike', 'code']

const mentionOf = (target: string): Mention =>
  target === 'channel' || target === 'echo' ? { kind: target } : { kind: 'person', userId: target }

const line = (content?: JSONContent[]): JSONContent => ({
  type: 'paragraph',
  ...(content?.length && { content }),
})

export function toDoc(body: string, names: readonly Named[]): JSONContent {
  const label = labelOf(names)
  const inline = (content: readonly Inline[]) =>
    content.map((part): JSONContent => {
      const marks: { type: string; attrs?: { href?: string } }[] = part.marks.map(type => ({
        type,
      }))
      if (part.kind === 'text') {
        if (part.named) marks.push({ type: LINK, attrs: { href: part.href } })
        return { type: 'text', text: part.text, marks }
      }
      const target = part.kind === 'person' ? part.userId : part.kind
      return { type: 'mention', attrs: { target, label: label(part).slice(1) }, marks }
    })
  const items = (all: readonly Inline[][]) =>
    all.map(item => ({ type: 'listItem', content: [line(inline(item))] }))
  const node = (block: Block): JSONContent => {
    switch (block.kind) {
      case 'line':
        return line(inline(block.content))
      case 'quote':
        return { type: 'blockquote', content: block.lines.map(one => line(inline(one))) }
      case 'bullets':
        return { type: 'bulletList', content: items(block.items) }
      case 'numbers':
        return { type: 'orderedList', attrs: { start: block.start }, content: items(block.items) }
      case 'code':
        return {
          type: 'codeBlock',
          ...(block.text && { content: [{ type: 'text', text: block.text }] }),
        }
    }
  }
  return { type: 'doc', content: parseMessage(body).map(node) }
}

/** An emoji's name, kept apart from a letter or number beside it: touching one, it would be sent as words. */
function nameOf(node: JSONContent, before?: JSONContent, after?: JSONContent) {
  const left = /[\p{L}\p{N}]$/u.test(before?.text ?? '') ? ' ' : ''
  const right = /^[\p{L}\p{N}]/u.test(after?.text ?? '') ? ' ' : ''
  return `${left}${emojiToken(String(node.attrs?.name))}${right}`
}

/** A paragraph's words as lines: pasted text can break inside one. */
function linesOf(paragraph: JSONContent): Inline[][] {
  const lines: Inline[][] = [[]]
  const nodes = paragraph.content ?? []
  for (const [i, node] of nodes.entries()) {
    const marks = MARKS.filter(mark => node.marks?.some(one => one.type === mark))
    if (node.type === 'hardBreak') lines.push([])
    else if (node.type === 'mention')
      lines.at(-1)?.push({ ...mentionOf(String(node.attrs?.target)), marks })
    else if (node.type === OWN_EMOJI)
      lines.at(-1)?.push({ kind: 'text', text: nameOf(node, nodes[i - 1], nodes[i + 1]), marks })
    else {
      const href = node.marks?.find(one => one.type === LINK)?.attrs?.href
      lines.at(-1)?.push({
        kind: 'text',
        text: node.text ?? '',
        marks,
        ...(href && { href: String(href), named: true }),
      })
    }
  }
  return lines
}

export function toDraft(doc: JSONContent): Draft {
  const names = new Map<string, string>()
  let blank = true
  const look = (node: JSONContent) => {
    if (node.type === 'mention') names.set(String(node.attrs?.target), String(node.attrs?.label))
    if (node.type === 'mention' || node.type === OWN_EMOJI || node.text?.trim()) blank = false
    node.content?.forEach(look)
  }
  look(doc)
  const items = (node: JSONContent) =>
    (node.content ?? []).flatMap(item => (item.content ?? []).flatMap(linesOf))
  const blocks = (doc.content ?? []).flatMap((node): Block[] => {
    switch (node.type) {
      case 'blockquote':
        return [{ kind: 'quote', lines: (node.content ?? []).flatMap(linesOf) }]
      case 'bulletList':
        return [{ kind: 'bullets', items: items(node) }]
      case 'orderedList':
        return [{ kind: 'numbers', start: Number(node.attrs?.start ?? 1), items: items(node) }]
      case 'codeBlock':
        return [{ kind: 'code', text: (node.content ?? []).map(one => one.text ?? '').join('') }]
      default:
        return linesOf(node).map(content => ({ kind: 'line', content }))
    }
  })
  return {
    body: writeMessage(blocks),
    names: [...names].map(([id, name]) => ({ id, name })),
    blank,
  }
}
