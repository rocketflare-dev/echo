/** A card as a message's body: the same words, for whatever draws no card. Pure. */

import type { z } from 'zod'
import { guarded, parseMessage, writeLine } from '../messages/format'
import { MESSAGE_BODY_MAX } from '../messages/index'
import { mayName, writeNamedLink } from '../messages/links'
import type { MessageCard, newCardSchema } from './index'

/**
 * `<@…>` as only words: an app reaches nobody by writing a token of ours. Every `<` before the `@` goes, or taking one
 * token apart would leave another: `<<@channel>>`.
 */
export const withoutTokens = (text: string) =>
  text.replace(/(?<!<)<+@(?:([^<>\s]{1,320})>)?/g, (_, name?: string) => `@${name ?? ''}`)

/** Whether a line is read as these words alone: no marks, no list, no link with words of its own. */
function readsAs(line: string, words: string): boolean {
  const [block, ...more] = parseMessage(line)
  if (more.length || block?.kind !== 'line') return false
  let read = ''
  for (const part of block.content) {
    if (part.kind !== 'text' || part.marks.length || part.named) return false
    read += part.text
  }
  return read === words
}

function plainLine(typed: string): string {
  const words = withoutTokens(typed)
  const line = guarded(writeLine([{ kind: 'text', text: words, marks: [] }]))
  if (readsAs(line, words)) return line
  // Every sign that could count. An address with one in it is then words, and no link.
  const signs = guarded(words.replace(/[*_~`\\]/g, '\\$&'))
  if (readsAs(signs, words)) return signs
  const all = guarded(words.replace(/[*_~`\\]|\[(?=[^\n]*\]\()/g, '\\$&'))
  // Words that cannot be written as they are lose their signs, and are never formatted.
  return readsAs(all, words) ? all : words.replace(/[*_~`\\[\]]/g, ' ')
}

/** Words that are to be shown as they are, whatever marks are in them. */
export const plainWords = (text: string) =>
  text.replace(/\r\n?/g, '\n').split('\n').map(plainLine).join('\n')

/** The words as a link, or the words and then the address where they cannot be one. */
function linked(typed: string, url: string | undefined): string {
  if (!url) return plainWords(typed)
  const words = withoutTokens(typed)
  const address = url.replace(/[()]/g, sign => (sign === '(' ? '%28' : '%29'))
  return mayName(words, address)
    ? writeNamedLink(words, address)
    : `${plainWords(typed)} ${address}`
}

/** An address with its `<` and `>` written as `%3C` and `%3E`. */
const address = (url: string) => new URL(url).href

/**
 * A card as it is kept. `above` and `text` are the caller's, who has decided what a mention in them does; everywhere
 * else a token is only words.
 */
export function keptCard(
  { icon, source, title, url, status, fields, actions, waiting }: z.output<typeof newCardSchema>,
  { above, text }: { above?: string | undefined; text?: string | undefined }
): MessageCard {
  return {
    ...(above && { above }),
    ...(icon && { icon }),
    ...(source && {
      source: {
        name: withoutTokens(source.name),
        ...(source.url && { url: address(source.url) }),
      },
    }),
    ...(title && { title: withoutTokens(title) }),
    ...(url && { url: address(url) }),
    ...(text && { text }),
    ...(status && { status: { ...status, label: withoutTokens(status.label) } }),
    fields: fields.map(field => ({
      name: withoutTokens(field.name),
      value: withoutTokens(field.value),
      ...(field.url && { url: address(field.url) }),
      ...(field.icon && { icon: field.icon }),
    })),
    actions: actions.map(action => ({
      label: withoutTokens(action.label),
      url: address(action.url),
    })),
    ...(waiting && { waiting }),
  }
}

/** `above` and `text` are written as they stand: their marks count. */
export function cardBody({
  above,
  source,
  title,
  url,
  status,
  text,
  fields,
  actions,
}: MessageCard): string {
  const heading = [
    source && linked(source.name, source.url),
    title && linked(title, url),
    status && plainWords(status.label),
  ]
  const lines = [
    above,
    heading.filter(Boolean).join(' · '),
    text,
    ...fields.map(field => `${plainWords(field.name)}: ${linked(field.value, field.url)}`),
    ...actions.map(action => linked(action.label, action.url)),
  ].filter((part): part is string => Boolean(part))
  // Whole lines only: half a link is not one.
  let body = ''
  for (const part of lines.join('\n').split('\n')) {
    if (body.length + part.length + 1 > MESSAGE_BODY_MAX) break
    body += `${body ? '\n' : ''}${part}`
  }
  return body || lines.join('\n').slice(0, MESSAGE_BODY_MAX)
}
