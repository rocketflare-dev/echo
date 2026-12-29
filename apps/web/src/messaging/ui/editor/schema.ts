/** What the message box can hold: exactly what a message can say (`messages/format.ts`), and nothing more. */
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { CustomEmoji } from '@rocketflare/shared/custom-emoji/index'
import { type EmojiList, loadEmoji } from '@rocketflare/shared/reactions/names'
import { Extension, InputRule, markInputRule, mergeAttributes, Node } from '@tiptap/core'
import { Blockquote } from '@tiptap/extension-blockquote'
import { Bold } from '@tiptap/extension-bold'
import { Code } from '@tiptap/extension-code'
import { CodeBlock } from '@tiptap/extension-code-block'
import { Document } from '@tiptap/extension-document'
import { HardBreak } from '@tiptap/extension-hard-break'
import { Italic } from '@tiptap/extension-italic'
import { BulletList, ListItem, OrderedList } from '@tiptap/extension-list'
import { Paragraph } from '@tiptap/extension-paragraph'
import { Strike } from '@tiptap/extension-strike'
import { Text } from '@tiptap/extension-text'
import { UndoRedo } from '@tiptap/extensions'
import { type EditorState, Plugin } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { STANDARD } from '../custom-emoji/standard'
import { Link } from './link'
import { OwnEmoji } from './own-emoji'

/** `sign`words`sign` just closed, at the edge of a word. */
const closed = (sign: string, times = 1) => {
  const one = sign === '*' ? '\\*' : sign
  const marks = one.repeat(times)
  return new RegExp(
    `(?<![\\p{L}\\p{N}${one}])${marks}((?![\\s${one}])[^${one}]*(?<!\\s))${marks}$`,
    'u'
  )
}

/** A person, `@channel` or Echo: one piece, taken out whole. */
export const MentionChip = Node.create({
  name: 'mention',
  group: 'inline',
  inline: true,
  atom: true,
  selectable: false,
  addAttributes: () => ({
    target: {
      default: '',
      parseHTML: el => el.getAttribute('data-target'),
      renderHTML: ({ target }) => ({ 'data-target': target }),
    },
    label: {
      default: '',
      parseHTML: el => el.getAttribute('data-label'),
      renderHTML: ({ label }) => ({ 'data-label': label }),
    },
  }),
  parseHTML: () => [{ tag: 'span[data-target][data-label]' }],
  renderHTML: ({ node, HTMLAttributes }) => [
    'span',
    mergeAttributes({ class: 'mention rounded px-1 font-medium' }, HTMLAttributes),
    `@${node.attrs.label}`,
  ],
  renderText: ({ node }) => `@${node.attrs.label}`,
})

let emoji: EmojiList | undefined
/** So that `:tada:` can be turned as its last colon is typed. */
export const readyEmoji = () =>
  loadEmoji().then(
    list => {
      emoji = list
      return list
    },
    () => undefined
  )

/** Words that turn into something as they are finished. */
const Typed = Extension.create<{ asksEcho: (from: number) => boolean }>({
  name: 'typed',
  addOptions: () => ({ asksEcho: () => false }),
  addInputRules() {
    return [
      new InputRule({
        find: /(?<![^\s(\ufffc]):([a-z0-9_+-]+):$/i,
        handler: ({ state, range, match }) => {
          const found = emoji?.byName.get((match[1] ?? '').toLowerCase())
          if (!found) return null
          state.tr.insertText(found, range.from, range.to)
        },
      }),
      // `@echo` typed out and followed on, without choosing it from the list, still asks Echo.
      new InputRule({
        find: /(?<![^\s(])@echo([\s,:])$/i,
        handler: ({ state, range, match }) => {
          if (!this.options.asksEcho(range.from)) return null
          const chip = state.schema.nodes.mention?.create({ target: 'echo', label: ECHO_NAME })
          if (!chip) return null
          state.tr.replaceWith(range.from, range.to, [chip, state.schema.text(match[1] ?? ' ')])
        },
      }),
    ]
  },
})

const EACH = new RegExp(STANDARD, 'gu')
const largerEmoji = ({ doc }: EditorState) => {
  const found: Decoration[] = []
  doc.descendants((node, pos, parent) => {
    if (!node.text || parent?.type.spec.code || node.marks.some(mark => mark.type.name === 'code'))
      return
    for (const { 0: run, index } of node.text.matchAll(EACH))
      found.push(Decoration.inline(pos + index, pos + index + run.length, { class: 'emoji' }))
  })
  return DecorationSet.create(doc, found)
}

/** Standard emoji as large as they are once sent. Only how they look: the words stay as they are. */
const LargerEmoji = Extension.create({
  name: 'largerEmoji',
  addProseMirrorPlugins: () => [
    new Plugin<DecorationSet>({
      state: {
        init: (_config, state) => largerEmoji(state),
        apply: (tr, last, _before, state) => (tr.docChanged ? largerEmoji(state) : last),
      },
      props: {
        decorations(state) {
          return this.getState(state)
        },
      },
    }),
  ],
})

export const extensions = ({
  onLink,
  findEmoji,
  ...options
}: {
  /** One of the workspace's own emoji by name, as known now. */
  findEmoji: (name: string) => CustomEmoji | undefined
  asksEcho: (from: number) => boolean
  /** The keys for a link were pressed. */
  onLink: () => void
}) => [
  Document,
  Paragraph,
  Text,
  UndoRedo,
  MentionChip,
  OwnEmoji.configure({ find: findEmoji }),
  Typed.configure(options),
  LargerEmoji,
  Link.configure({ onAsk: onLink }),
  // Only ever pasted: Shift+Enter starts a new line of its own, so `- ` works on each.
  HardBreak.extend({ addKeyboardShortcuts: () => ({}) }),
  Bold.extend({
    addInputRules() {
      return [closed('*', 2), closed('*')].map(find => markInputRule({ find, type: this.type }))
    },
    addPasteRules: () => [],
  }),
  Italic.extend({
    addInputRules() {
      return [markInputRule({ find: closed('_'), type: this.type })]
    },
    addPasteRules: () => [],
  }),
  Strike.extend({
    addInputRules() {
      return [closed('~', 2), closed('~')].map(find => markInputRule({ find, type: this.type }))
    },
    addPasteRules: () => [],
    addKeyboardShortcuts() {
      return { 'Mod-Shift-x': () => this.editor.commands.toggleStrike() }
    },
  }),
  Code.extend({
    excludes: '',
    addInputRules() {
      return [markInputRule({ find: closed('`'), type: this.type })]
    },
    addPasteRules: () => [],
  }),
  CodeBlock,
  Blockquote.extend({ content: 'paragraph+' }),
  BulletList,
  OrderedList,
  // One level: a message has no lists inside lists.
  ListItem.extend({ content: 'paragraph' }),
]
