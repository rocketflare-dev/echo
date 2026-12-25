/**
 * What is being written. The box shows `@Name`; each mention is a span of that text which knows
 * whom it means, so two people of one name stay apart and a name that is edited stops being one.
 * Pure.
 */
import { ECHO_MENTION, ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { CHANNEL_MENTION, personMention, splitMentions } from '@rocketflare/shared/mentions/index'

export interface Span {
  start: number
  end: number
  /** A person's id, or `channel`. */
  target: string
}

export interface Draft {
  text: string
  mentions: Span[]
}

export const EMPTY_DRAFT: Draft = { text: '', mentions: [] }

export interface Named {
  id: string
  name: string | null
}

export const mentionLabel = (names: readonly Named[], userId: string) =>
  `@${names.find(one => one.id === userId)?.name?.trim() || 'someone'}`

/** A message's text as it reads: names in place of tokens. */
export function plainText(body: string, names: readonly Named[]) {
  return fromWire(body, names).text
}

export function fromWire(body: string, names: readonly Named[]): Draft {
  let text = ''
  const mentions: Span[] = []
  for (const part of splitMentions(body)) {
    if (part.kind === 'text') {
      text += part.text
      continue
    }
    const target = part.kind === 'person' ? part.userId : part.kind
    const label =
      part.kind === 'person'
        ? mentionLabel(names, part.userId)
        : `@${part.kind === 'echo' ? ECHO_NAME : part.kind}`
    mentions.push({ start: text.length, end: text.length + label.length, target })
    text += label
  }
  return { text, mentions }
}

/** What is sent: tokens in place of the names that are still whole words. */
export function toWire({ text, mentions }: Draft): string {
  let body = ''
  let from = 0
  for (const span of mentions) {
    // Letters added to the end of a name make it another word.
    if (/^[\p{L}\p{N}_]/u.test(text.slice(span.end))) continue
    body += text.slice(from, span.start)
    body +=
      span.target === 'channel'
        ? CHANNEL_MENTION
        : span.target === 'echo'
          ? ECHO_MENTION
          : personMention(span.target)
    from = span.end
  }
  return body + text.slice(from)
}

/**
 * The text changed: mentions before the change stay, those after it move, those it touched are no
 * longer mentions. The caret says where the change ended, which tells two equal names apart.
 */
export function editDraft(draft: Draft, text: string, caret = text.length): Draft {
  const old = draft.text
  const tail = text.slice(caret)
  const trusted = caret < text.length && old.endsWith(tail)
  const newLimit = trusted ? caret : text.length
  const oldLimit = trusted ? old.length - tail.length : old.length

  let start = 0
  while (start < newLimit && start < oldLimit && old[start] === text[start]) start++
  let same = 0
  while (same < newLimit - start && same < oldLimit - start) {
    if (old[oldLimit - 1 - same] !== text[newLimit - 1 - same]) break
    same++
  }
  const oldEnd = oldLimit - same
  const delta = text.length - old.length

  const mentions = draft.mentions.flatMap(span => {
    if (span.end <= start) return [span]
    if (span.start >= oldEnd) return [{ ...span, start: span.start + delta, end: span.end + delta }]
    return []
  })
  return { text, mentions }
}

/** The `@words` the caret is at the end of, or `null`. */
export function mentionQuery(draft: Draft, caret: number): { from: number; q: string } | null {
  const before = draft.text.slice(0, caret)
  const match = /(?:^|[\s(])@((?:[^@\s][^@\n]{0,30})?)$/.exec(before)
  if (!match) return null
  const q = match[1] ?? ''
  const from = caret - q.length - 1
  if (draft.mentions.some(span => from < span.end && caret > span.start)) return null
  return { from, q }
}

/**
 * `@echo` typed out and followed on, without choosing it from the list, still asks Echo. `value` is
 * one typed character longer than before. `dismissed`: where an `@` was that Esc said no to.
 */
export function typedEcho(draft: Draft, caret: number, dismissed: number | null): Draft {
  const match = /(?:^|[\s(])@echo[\s,:]$/i.exec(draft.text.slice(0, caret))
  if (!match) return draft
  const end = caret - 1
  const start = end - ECHO_NAME.length - 1
  if (start === dismissed || draft.mentions.some(span => start < span.end && end > span.start))
    return draft
  const mentions = [...draft.mentions, { start, end, target: 'echo' }]
  return { ...draft, mentions: mentions.sort((a, b) => a.start - b.start) }
}

/** Put `@label ` where `@words` was. */
export function insertMention(
  draft: Draft,
  from: number,
  to: number,
  target: string,
  label: string
): { draft: Draft; caret: number } {
  const inserted = `@${label} `
  const next = editDraft(
    draft,
    draft.text.slice(0, from) + inserted + draft.text.slice(to),
    from + inserted.length
  )
  const span = { start: from, end: from + inserted.length - 1, target }
  return {
    draft: { ...next, mentions: [...next.mentions, span].sort((a, b) => a.start - b.start) },
    caret: from + inserted.length,
  }
}
