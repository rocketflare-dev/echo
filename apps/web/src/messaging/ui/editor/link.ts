/** Links with words of their own in the message box: the mark, and an address pasted over words. */
import { linkAddress, mayName } from '@rocketflare/shared/messages/links'
import { type Editor, getMarkRange, InputRule, Mark } from '@tiptap/core'
import type { EditorView } from '@tiptap/pm/view'

export const LINK = 'link'

export const Link = Mark.create<{ onAsk: () => void }>({
  name: LINK,
  // Typing on after it is not in it.
  inclusive: false,
  // A message has no code in a link's words.
  excludes: `${LINK} code`,
  addOptions: () => ({ onAsk: () => {} }),
  addAttributes: () => ({ href: { default: null } }),
  parseHTML: () => [
    {
      tag: 'a[href]',
      getAttrs: el => {
        const href = el.getAttribute('href') ?? ''
        const address = /^https?:/i.test(href) ? linkAddress(href) : null
        return address && mayName(el.textContent ?? '', address) ? { href: address } : false
      },
    },
  ],
  renderHTML: ({ HTMLAttributes: { href } }) => [
    'a',
    { href, title: href, class: 'text-link underline underline-offset-2', rel: 'noopener' },
    0,
  ],
  addInputRules() {
    return [
      new InputRule({
        find: /\[([^[\]]+)\]\((https?:\/\/[^\s<>()]+)\)$/i,
        handler: ({ state, range, match: [, words = '', typed = ''] }) => {
          const href = linkAddress(typed)
          if (!href || !mayName(words, href)) return null
          state.tr.replaceWith(
            range.from,
            range.to,
            state.schema.text(words, [this.type.create({ href })])
          )
        },
      }),
    ]
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Shift-u': () => {
        if (!this.editor.isActive('codeBlock')) this.options.onAsk()
        return true
      },
    }
  },
})

/** An address pasted over selected words becomes their link. `true`: that is what it was. */
export function pasteOver(view: EditorView, event: ClipboardEvent): boolean {
  const pasted = event.clipboardData?.getData('text/plain').trim() ?? ''
  const { from, to, empty, $from } = view.state.selection
  const mark = view.state.schema.marks[LINK]
  if (empty || !mark || $from.parent.type.spec.code || !/^https?:\/\//i.test(pasted)) return false
  const href = linkAddress(pasted)
  if (!href || !mayName(view.state.doc.textBetween(from, to, ' '), href)) return false
  view.dispatch(view.state.tr.addMark(from, to, mark.create({ href })).scrollIntoView())
  return true
}

/** What a link would be put on: the words selected, the link the caret is in, or nothing yet. */
export function linkTarget({ state }: Editor) {
  const { from, to, empty, $from } = state.selection
  const type = state.schema.marks[LINK]
  const around = type && getMarkRange($from, type)
  const range = empty && around ? around : { from, to }
  let href = ''
  state.doc.nodesBetween(range.from, range.to, node => {
    href ||= String(node.marks.find(mark => mark.type === type)?.attrs.href ?? '')
  })
  return { ...range, href, words: state.doc.textBetween(range.from, range.to, ' ') }
}
