/**
 * One of the workspace's own emoji in the message box: a picture, taken out whole. A `:name:` the workspace has becomes
 * one however it came, by choosing, typing, pasting or a draft; what is sent is its name again (`body.ts`).
 */
import {
  type CustomEmoji,
  emojiPictureUrl,
  emojiToken,
  splitEmoji,
} from '@rocketflare/shared/custom-emoji/index'
import { mergeAttributes, Node } from '@tiptap/core'
import { type EditorState, Plugin, type Transaction } from '@tiptap/pm/state'
import { EMOJI_BOX } from '../custom-emoji/standard'
import { LINK } from './link'

export const OWN_EMOJI = 'ownEmoji'
/** Marks a transaction sent because the workspace's list has come or changed. */
export const EMOJI_LISTED = 'emojiListed'

type Find = (name: string) => CustomEmoji | undefined

/** After a backtick that is not closed yet: code being typed. */
export const inCode = (before: string) => before.split('`').length % 2 === 0

/** Each name in ordinary words made a picture: not in code or a link, as in a message. */
function drawn({ doc, schema, tr }: EditorState, find: Find): Transaction | null {
  const type = schema.nodes[OWN_EMOJI]
  if (!type) return null
  doc.descendants((node, pos, parent) => {
    if (!node.text?.includes(':') || parent?.type.spec.code) return
    if (node.marks.some(mark => mark.type.name === 'code' || mark.type.name === LINK)) return
    let at = pos
    for (const part of splitEmoji(node.text, find)) {
      const { length } = typeof part === 'string' ? part : emojiToken(part.name)
      if (typeof part !== 'string' && !inCode(node.text.slice(0, at - pos)))
        tr.replaceWith(
          tr.mapping.map(at),
          tr.mapping.map(at + length),
          type.create({ name: part.name }, null, node.marks)
        )
      at += length
    }
  })
  return tr.docChanged ? tr : null
}

export const OwnEmoji = Node.create<{ find: Find }>({
  name: OWN_EMOJI,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  draggable: false,
  addOptions: () => ({ find: () => undefined }),
  addAttributes: () => ({
    name: {
      default: '',
      parseHTML: el => el.getAttribute('data-emoji'),
      renderHTML: ({ name }) => ({ 'data-emoji': name }),
    },
  }),
  parseHTML: () => [{ tag: 'img[data-emoji]' }],
  renderHTML({ node, HTMLAttributes }) {
    const token = emojiToken(node.attrs.name)
    const id = this.options.find(node.attrs.name)?.id
    return [
      'img',
      mergeAttributes(
        { class: EMOJI_BOX, alt: token, title: token, draggable: 'false' },
        id ? { src: emojiPictureUrl(id) } : {},
        HTMLAttributes
      ),
    ]
  },
  renderText: ({ node }) => emojiToken(node.attrs.name),
  addProseMirrorPlugins() {
    const { find } = this.options
    return [
      new Plugin({
        appendTransaction: (all, _before, state) =>
          all.some(tr => tr.docChanged || tr.getMeta(EMOJI_LISTED)) ? drawn(state, find) : null,
      }),
    ]
  },
})
