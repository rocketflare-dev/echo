import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { nameInToken } from '@rocketflare/shared/custom-emoji/index'
import { type Node as DocNode, Fragment, Slice } from '@tiptap/pm/model'
import { Selection } from '@tiptap/pm/state'
import { type Editor, EditorContent, useEditor } from '@tiptap/react'
import {
  type ReactNode,
  type Ref,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import { emojiByName, useCustomEmoji } from '../custom-emoji/useCustomEmoji'
import { useIsGuest } from '../guests/useIsGuest'
import { isTouch } from '../touch'
import { type Draft, toDoc, toDraft } from './body'
import { LINK, pasteOver } from './link'
import { EMOJI_LISTED } from './own-emoji'
import { SuggestionList } from './SuggestionList'
import { extensions, lastFace, readyEmoji } from './schema'
import { SelectionToolbar } from './Toolbar'
import {
  type MentionChannel,
  type Option,
  type Query,
  queryAt,
  useSuggestions,
} from './useSuggestions'

/** What a button beside the box, or a key elsewhere, asks of it. */
export interface MessageBox {
  /** Puts the caret at the end. */
  focus: () => void
  blur: () => void
  clear: () => void
  /** Puts text where the caret was, and goes on typing after it. */
  insert: (text: string) => void
  /** Goes on typing after Echo's mention, put first if there is none. */
  askEcho: () => void
}

const sameQuery = (a: Query | null, b: Query | null) =>
  a?.from === b?.from && a?.q === b?.q && a?.sign === b?.sign

/** A line of its own, in whatever the caret is in; an empty item or quoted line leaves it. */
const newLine = (editor: Editor) =>
  editor.commands.first(({ commands }) => [
    () => commands.newlineInCode(),
    () => commands.splitListItem('listItem'),
    () => commands.liftEmptyBlock(),
    () => commands.splitBlock(),
  ])

/** The caret at `at`, or at the end. At once: the editor's own command waits a frame, and could take the focus back. */
function focusAt(editor: Editor, at?: number) {
  const { doc, tr } = editor.state
  const caret = at === undefined ? Selection.atEnd(doc) : Selection.near(doc.resolve(at))
  editor.view.dispatch(tr.setSelection(caret).scrollIntoView())
  editor.view.focus()
}

/**
 * The words of a message as they will look. `@` offers people, `#` channels and `:` emoji (a combobox with a list).
 * It holds its own text, starting from `draft`, and tells each change.
 */
export function MessageInput({
  channel,
  draft,
  onDraft,
  boxRef,
  label,
  className,
  asksEcho = false,
  placeholder,
  onEditor,
  onLink,
  onEnter,
  onKey,
  onPaste,
}: {
  channel: MentionChannel
  draft: Draft
  onDraft: (draft: Draft) => void
  boxRef: Ref<MessageBox>
  label: string
  className: string
  /** A new message can ask Echo; an edit asks nothing. */
  asksEcho?: boolean
  /** Told the editor, for its formatting buttons (`Toolbar`) wherever they stand. */
  onEditor?: (editor: Editor) => void
  /** A link is asked for: `LinkModal`, which is a form of its own, so not drawn in here. */
  onLink: () => void
  /** Shown while the box is empty. */
  placeholder?: ReactNode
  onEnter: () => void
  /** Any other key, first. `true`: it is dealt with. */
  onKey?: (event: KeyboardEvent) => boolean
  /** `true`: what was pasted is dealt with. */
  onPaste?: (event: ClipboardEvent) => boolean
}) {
  // Off where the workspace has turned Ask Echo off (Settings, Domains).
  const guest = useIsGuest()
  const echoOn = useNavGuard()({ domain: ASK_ECHO_ID }) && !guest
  const echo = asksEcho && echoOn && !channel.withEcho
  const listId = useId()
  const [query, setQuery] = useState<Query | null>(null)
  /** Which the arrows moved to, by id: the list can change under them. */
  const [active, setActive] = useState<string | null>(null)
  /** Where the `@`, `#` or `:` was that Esc closed the list for. */
  const [dismissed, setDismissed] = useState<number | null>(null)

  // Nobody to mention in the conversation with Echo: everything said there asks it.
  const shown =
    query && query.from !== dismissed && !(channel.withEcho && query.sign === '@') ? query : null
  const { options, loading } = useSuggestions(channel, shown, echo)
  const open = options.length > 0
  // Asked for only once a name could be there.
  const own = useCustomEmoji(/:[a-z0-9]/i.test(draft.body)).data?.items
  const at = Math.max(
    0,
    options.findIndex(option => option.id === active)
  )

  const pick = (option: Option | undefined) => {
    if (!option || option.disabled || !shown || !editor) return
    const words =
      option.kind === 'emoji'
        ? [{ type: 'text', text: `${option.emoji} ` }]
        : option.kind === 'channel'
          ? [
              {
                type: 'text',
                text: option.label,
                marks: [{ type: LINK, attrs: { href: option.href } }],
              },
              { type: 'text', text: ' ' },
            ]
          : [
              { type: 'mention', attrs: { target: option.target, label: option.label } },
              { type: 'text', text: ' ' },
            ]
    editor
      .chain()
      .focus()
      .insertContentAt({ from: shown.from, to: shown.from + shown.q.length + 1 }, words)
      .run()
    setActive(null)
  }

  const keyDown = (event: KeyboardEvent): boolean => {
    if (event.isComposing || event.keyCode === 229) return false
    const enter = event.key === 'Enter' && !event.shiftKey
    if (open) {
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const step = event.key === 'ArrowDown' ? 1 : -1
        setActive(options[(at + step + options.length) % options.length]?.id ?? null)
        return true
      }
      if (enter || (event.key === 'Tab' && !event.shiftKey)) {
        pick(options[at])
        return true
      }
      if (event.key === 'Escape') {
        event.stopPropagation()
        setDismissed(shown?.from ?? null)
        return true
      }
    }
    // Still looking for the name: sending now would send it as plain text.
    if (enter && shown?.q && loading) return true
    if (onKey?.(event)) return true
    if (event.key !== 'Enter') return false
    if (event.shiftKey && editor) {
      const face = lastFace(editor.state)
      if (face) editor.view.dispatch(face)
      newLine(editor)
    } else onEnter()
    return true
  }

  // The editor is made once: it asks here for what is true now.
  const now = useRef({ echo, dismissed, keyDown, onPaste, onLink, own })
  now.current = { echo, dismissed, keyDown, onPaste, onLink, own }

  const editor = useEditor({
    extensions: extensions({
      asksEcho: from => now.current.echo && now.current.dismissed !== from,
      onLink: () => now.current.onLink(),
      findEmoji: name => now.current.own && emojiByName(now.current.own).get(name),
    }),
    content: toDoc(draft.body, draft.names),
    coreExtensionOptions: { clipboardTextSerializer: { blockSeparator: '\n' } },
    editorProps: {
      attributes: {
        role: 'combobox',
        'aria-label': label,
        'aria-multiline': 'true',
        'aria-autocomplete': 'list',
        'aria-expanded': String(open),
        ...(open && { 'aria-controls': listId, 'aria-activedescendant': `${listId}-${at}` }),
        class: className,
      },
      handleKeyDown: (_view, event) => now.current.keyDown(event),
      handlePaste: (view, event) =>
        (now.current.onPaste?.(event) ?? false) || pasteOver(view, event),
      // Every line, an empty one too.
      clipboardTextParser: (text, _context, _plain, view) => {
        const { paragraph } = view.state.schema.nodes
        const lines = text.replace(/\r\n?/g, '\n').split('\n')
        const nodes = lines.flatMap((line): DocNode[] => {
          const node = paragraph?.create(null, line ? view.state.schema.text(line) : null)
          return node ? [node] : []
        })
        return new Slice(Fragment.from(nodes), 1, 1)
      },
    },
    onUpdate: ({ editor: box }) => {
      onDraft(toDraft(box.getJSON()))
      setActive(null)
      if (!/[@#:]/.test(box.getText())) setDismissed(null)
    },
    onTransaction: ({ editor: box }) => {
      const next = box.isFocused ? queryAt(box.state) : null
      setQuery(last => (sameQuery(last, next) ? last : next))
    },
    onFocus: ({ editor: box }) => {
      setQuery(queryAt(box.state))
      void readyEmoji()
    },
    onBlur: () => setQuery(null),
  })

  useEffect(() => onEditor?.(editor), [editor, onEditor])

  // Names already in the box, in a draft or typed before the list came.
  useEffect(() => {
    if (own && !editor.isDestroyed)
      editor.view.dispatch(
        editor.state.tr.setMeta(EMOJI_LISTED, true).setMeta('addToHistory', false)
      )
  }, [editor, own])

  useImperativeHandle(boxRef, () => ({
    focus: () => focusAt(editor),
    blur: () => editor.view.dom.blur(),
    clear: () => {
      editor.commands.clearContent(true)
      setDismissed(null)
    },
    insert: text => {
      const { $from } = editor.state.selection
      const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc')
      // An `@` right after a word is an address, not a mention.
      let words = text === '@' && /\S$/.test(before) ? ' @' : text
      // One of the workspace's own is drawn only where no letter or number touches it.
      if (nameInToken(text)) words = `${/[\p{L}\p{N}]$/u.test(before) ? ' ' : ''}${text} `
      setDismissed(null)
      editor.view.dispatch(editor.state.tr.insertText(words))
      // A frame later: a picker that is closing hands the focus back to its button first.
      requestAnimationFrame(() => editor.isDestroyed || editor.view.focus())
    },
    askEcho: () => {
      let after: number | null = null
      editor.state.doc.descendants((node, pos) => {
        if (after === null && node.type.name === 'mention' && node.attrs.target === 'echo')
          after = pos + 1
      })
      if (after === null) {
        const chip = { type: 'mention', attrs: { target: 'echo', label: ECHO_NAME } }
        const first = editor.state.doc.firstChild
        // Not into a list, a quote or code: on a line of its own above.
        const words = [chip, { type: 'text', text: ' ' }]
        if (first?.type.name === 'paragraph') editor.commands.insertContentAt(1, words)
        else editor.commands.insertContentAt(0, { type: 'paragraph', content: words })
        after = 2
      }
      const spaced = editor.state.doc.resolve(after).nodeAfter?.text?.startsWith(' ')
      const caret = spaced ? after + 1 : after
      focusAt(editor, caret)
    },
  }))

  return (
    <div className="relative min-w-0 flex-1">
      <div className="relative">
        {placeholder && draft.body === '' && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 flex items-center gap-1 text-muted text-sm"
          >
            {placeholder}
          </span>
        )}
        <EditorContent editor={editor} />
        {!isTouch() && <SelectionToolbar editor={editor} onLink={onLink} />}
      </div>
      {open && <SuggestionList id={listId} options={options} at={at} onPick={pick} />}
    </div>
  )
}
