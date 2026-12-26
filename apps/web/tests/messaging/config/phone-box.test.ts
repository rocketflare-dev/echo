/** The phone app's message box: the mentions in it, whatever order Android tells of text and caret in. */
import { toWire } from '@rocketflare/shared/mentions/draft'
import { describe, expect, it } from 'vitest'
import {
  type Box,
  boxOf,
  draftToKeep,
  EMPTY_BOX,
  emptied,
  keptDraft,
  labelOf,
  picked,
  queryIn,
  selected,
  typed,
  withAt,
} from '../../../../mobile/src/conversation/box'
import { ANN, channel, ME } from './phone'

const NOW = 1_000_000
const LATER = NOW + 10_000
type Order = 'text first' | 'caret first'
const ORDERS: Order[] = ['text first', 'caret first']

/** One change by the keyboard: `text` is all there is now, with the caret at `caret`. */
function change(box: Box, order: Order, text: string, caret: number, echo = false): Box {
  const at = { start: caret, end: caret }
  return order === 'text first'
    ? selected(typed(box, text, echo, LATER), at, LATER)
    : typed(selected(box, at, LATER), text, echo, LATER)
}
/** Letter by letter at the caret. */
function type(box: Box, order: Order, letters: string, echo = false): Box {
  let now = box
  for (const letter of letters) {
    const { text } = now.draft
    const { end } = now.selection
    now = change(now, order, text.slice(0, end) + letter + text.slice(end), end + 1, echo)
  }
  return now
}
const caretTo = (box: Box, at: number) => selected(box, { start: at, end: at }, LATER)
const hiAnn = (order: Order) => picked(type(EMPTY_BOX, order, 'Hi @an'), ANN, 'Ann Lee')
const wire = (box: Box) => toWire(box.draft)

describe.each(ORDERS)('mentions, %s', order => {
  it('R2: one chosen from the list is sent as that person', () => {
    const box = type(hiAnn(order), order, 'how are you')
    expect(box.draft.text).toBe('Hi @Ann Lee how are you')
    expect(wire(box)).toBe(`Hi <@${ANN}> how are you`)
  })

  it('R2: stays right when text goes in before it, and between two', () => {
    let box = type(hiAnn(order), order, 'and @me')
    box = picked(box, ME, 'Olivia')
    box = type(caretTo(box, 0), order, 'Oh ')
    box = type(caretTo(box, 'Oh Hi @Ann Lee '.length), order, 'x ')
    expect(wire(box).trim()).toBe(`Oh Hi <@${ANN}> x and <@${ME}>`)
  })

  it('R2: a letter typed inside a name makes it text again', () => {
    const box = type(caretTo(hiAnn(order), 'Hi @An'.length), order, 'x')
    expect(wire(box).trim()).toBe('Hi @Anxn Lee')
  })

  it('R2: a letter deleted at its end makes it text, not somebody half named', () => {
    const start = caretTo(hiAnn(order), 'Hi @Ann Lee'.length)
    const box = change(start, order, 'Hi @Ann Le ', 'Hi @Ann Le'.length)
    expect(wire(box)).not.toContain('<@')
  })

  it('R2: a word the keyboard corrects before it leaves it alone', () => {
    let box = type(caretTo(hiAnn(order), 0), order, 'teh ')
    box = change(box, order, 'the Hi @Ann Lee ', 4)
    expect(wire(box).trim()).toBe(`the Hi <@${ANN}>`)
  })

  it('R2: a word the keyboard corrects behind it leaves it alone', () => {
    let box = type(hiAnn(order), order, 'thsi')
    box = change(box, order, 'Hi @Ann Lee this ', 'Hi @Ann Lee this '.length)
    expect(wire(box)).toBe(`Hi <@${ANN}> this `)
  })

  it('R2: a paste before it moves it, and one over it takes it out', () => {
    const start = hiAnn(order)
    const before = change(caretTo(start, 0), order, 'See the list. Hi @Ann Lee ', 14)
    expect(wire(before)).toBe(`See the list. Hi <@${ANN}> `)
    const all = selected(start, { start: 0, end: start.draft.text.length }, LATER)
    expect(wire(change(all, order, 'gone', 4))).toBe('gone')
  })

  it('R2: @echo typed out asks Echo, and pasted it does not', () => {
    expect(wire(type(EMPTY_BOX, order, '@echo hello', true))).toBe('<@echo> hello')
    expect(wire(type(EMPTY_BOX, order, '@echo hello', false))).toBe('@echo hello')
    expect(wire(change(EMPTY_BOX, order, '@echo hello', 11, true))).toBe('@echo hello')
  })

  it('R2: what follows the @ is looked for only with the caret behind it', () => {
    const box = type(EMPTY_BOX, order, 'Hi @an')
    expect(queryIn(box)?.q).toBe('an')
    expect(queryIn(caretTo(box, 2))).toBeNull()
  })

  it('R2: a message typed while the box is being emptied loses none of the last one’s words to it', () => {
    let box = emptied(type(EMPTY_BOX, order, 'One'), NOW)
    // The phone has not heard yet: its text still starts with what was sent.
    for (const text of ['OneT', 'OneTw', 'OneTwo']) {
      const at = { start: text.length, end: text.length }
      box =
        order === 'text first'
          ? selected(typed(box, text, false, NOW + 50), at, NOW + 50)
          : typed(selected(box, at, NOW + 50), text, false, NOW + 50)
    }
    expect(box.draft.text).toBe('Two')
  })
})

describe('the box', () => {
  it('R2: words that begin like the message just sent are kept once the box was emptied', () => {
    const sent = emptied(type(EMPTY_BOX, 'text first', 'ok'), NOW)
    const empty = selected(sent, { start: 0, end: 0 }, NOW + 20)
    expect(typed(empty, 'ok then', false, NOW + 40).draft.text).toBe('ok then')
    expect(typed(sent, 'ok then', false, LATER).draft.text).toBe('ok then')
  })

  it('R2: the @ button makes a mention, also right after a word', () => {
    expect(withAt(EMPTY_BOX).draft.text).toBe('@')
    const box = withAt(type(EMPTY_BOX, 'text first', 'Hi'))
    expect(box.draft.text).toBe('Hi @')
    expect(queryIn(box)?.q).toBe('')
  })

  it('R4: a draft is kept with its mentions', () => {
    const { draft } = hiAnn('text first')
    expect(wire(boxOf(keptDraft(draftToKeep(draft))))).toBe(toWire(draft))
    expect(keptDraft('not a draft').text).toBe('')
  })
})

describe('what the empty box says', () => {
  it('has a # for a public channel only', () => {
    expect(labelOf(channel(), null)).toBe('Message #general')
    expect(labelOf(channel({ kind: 'private' }), null)).toBe('Message general')
    expect(labelOf(channel({ kind: 'private' }), 'root')).toBe('Reply in thread')
  })
})
