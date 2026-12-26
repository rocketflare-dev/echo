/**
 * The text being written, and where the caret is in it. Android tells of a change of text and of the caret
 * apart, in either order, and a keyboard may replace a whole word: the mentions in the text must still be
 * the ones that were chosen. Pure.
 */
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelTitle } from '@rocketflare/shared/channels/names'
import {
  type Draft,
  EMPTY_DRAFT,
  editDraft,
  insertMention,
  mentionQuery,
  typedEcho,
} from '@rocketflare/shared/mentions/draft'
import { z } from 'zod'

/** What the empty box says. Only a public channel has a `#`: a private one has a lock everywhere. */
export function labelOf(channel: Channel, rootId: string | null): string {
  if (channel.withEcho) return rootId ? 'Ask a follow-up' : 'Ask Echo a question'
  if (rootId) return 'Reply in thread'
  return `Message ${channel.kind === 'public' ? '#' : ''}${channelTitle(channel)}`
}

export interface Selection {
  start: number
  end: number
}

export interface Box {
  draft: Draft
  selection: Selection
  /** Where the selection ended before it was last told to have moved, until the text changes. */
  from: number | null
  /** What was just sent, until the phone's own box is empty: what is typed meanwhile comes behind it. */
  sent?: { texts: string[]; until: number }
}

/** As long as it can take the phone to hear that the box was emptied. */
const EMPTYING_MS = 500

export const boxOf = (draft: Draft): Box => {
  const end = draft.text.length
  return { draft, selection: { start: end, end }, from: null }
}
export const EMPTY_BOX = boxOf(EMPTY_DRAFT)

/** Empty, for the next message. */
export const emptied = ({ draft, sent }: Box, now: number): Box => ({
  ...EMPTY_BOX,
  // The ones before may still be in front of it.
  sent: { texts: [...(sent?.texts ?? []), draft.text], until: now + EMPTYING_MS },
})

/** The phone says where the caret is. */
export function selected(box: Box, { start, end }: Selection, now = Date.now()): Box {
  // Told of the text that was sent, until the caret of an empty box says that it is gone.
  if (box.sent && now < box.sent.until) return end === 0 ? { ...box, sent: undefined } : box
  const { selection } = box
  if (selection.start === start && selection.end === end) return box
  return { ...box, selection: { start, end }, from: selection.end }
}

/** Where the caret is after this change, or `null` when what is known does not fit it. */
function caretAfter({ draft, selection, from }: Box, text: string): number | null {
  const old = draft.text
  const grown = text.length - old.length
  // Told before the text: it has moved as far as the text has grown.
  if (from !== null && selection.start === selection.end && from + grown === selection.end)
    if (old.slice(from) === text.slice(selection.end)) return selection.end
  // To be told after it: what was behind the caret still is.
  const caret = selection.end + grown
  return caret >= 0 && old.slice(selection.end) === text.slice(caret) ? caret : null
}

/** With nothing else to go by: behind the part that differs. */
function endOfChange(old: string, text: string): number {
  let same = 0
  const most = Math.min(old.length, text.length)
  while (same < most && old.at(-1 - same) === text.at(-1 - same)) same++
  return text.length - same
}

/** The new part of a text that still starts with what was sent: all of it, or only the last of it. */
function behindSent(texts: readonly string[], told: string): string | null {
  for (let i = 0; i < texts.length; i++) {
    const sent = texts.slice(i).join('')
    if (told.startsWith(sent)) return told.slice(sent.length)
  }
  return null
}

/** The phone says what the text is now. `echo`: `@echo` typed out asks Echo here. */
export function typed(box: Box, told: string, echo: boolean, now = Date.now()): Box {
  const { draft, sent } = box
  const behind = sent && now < sent.until ? behindSent(sent.texts, told) : null
  const text = behind ?? told
  if (text === draft.text) return box
  const known = caretAfter(box, text)
  const caret = known ?? endOfChange(draft.text, text)
  let next = editDraft(draft, text, known ?? text.length)
  // One letter, or the keyboard finished the word that was being typed. Never a paste.
  const grown = text.length - draft.text.length
  const finished = grown > 1 && mentionQuery(draft, caret - grown) !== null
  if (echo && (grown === 1 || finished)) next = typedEcho(next, caret, null)
  const selection = { start: caret, end: caret }
  return { draft: next, selection, from: null, ...(behind !== null && { sent }) }
}

/** The `@words` the caret is at the end of. */
export const queryIn = ({ draft, selection }: Box) =>
  selection.start === selection.end ? mentionQuery(draft, selection.end) : null

/** Somebody was chosen from the list. */
export function picked(box: Box, target: string, label: string): Box {
  const query = queryIn(box)
  if (!query) return box
  const { draft, caret } = insertMention(box.draft, query.from, box.selection.end, target, label)
  return { draft, selection: { start: caret, end: caret }, from: null }
}

/** Puts an `@` where the caret is. Right after a word it would be an address, not a mention. */
export function withAt({ draft, selection }: Box): Box {
  const before = draft.text.slice(0, selection.start)
  const added = /[^\s(]$/.test(before) ? ' @' : '@'
  const caret = selection.start + added.length
  return {
    draft: editDraft(draft, before + added + draft.text.slice(selection.end), caret),
    selection: { start: caret, end: caret },
    from: null,
  }
}

const draftSchema = z.object({
  text: z.string(),
  mentions: z.array(
    z.object({ start: z.number().int(), end: z.number().int(), target: z.string() })
  ),
})
export const draftName = (channelId: string, rootId: string | null) =>
  `draft-${rootId ?? channelId}`
/** The phone keeps text. Nothing written is nothing to keep. */
export const draftToKeep = (draft: Draft) => (draft.text ? JSON.stringify(draft) : '')
export function keptDraft(text: string): Draft {
  try {
    return draftSchema.parse(JSON.parse(text))
  } catch {
    return EMPTY_DRAFT
  }
}
