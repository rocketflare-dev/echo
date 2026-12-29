import {
  BoldIcon,
  ChevronRightIcon,
  CodeBracketIcon,
  CodeBracketSquareIcon,
  ItalicIcon,
  LinkIcon,
  ListBulletIcon,
  NumberedListIcon,
  StrikethroughIcon,
} from '@heroicons/react/24/outline'
import { type Editor, useEditorState } from '@tiptap/react'
import { BubbleMenu } from '@tiptap/react/menus'
import { LINK } from './link'

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)
const keys = (letter: string, shift = false) =>
  isMac ? `${shift ? '⇧' : ''}⌘${letter}` : `Ctrl+${shift ? 'Shift+' : ''}${letter}`

const TOOLS = [
  {
    name: 'bold',
    label: 'Bold',
    Icon: BoldIcon,
    hint: keys('B'),
    run: (e: Editor) => e.chain().focus().toggleBold().run(),
  },
  {
    name: 'italic',
    label: 'Italic',
    Icon: ItalicIcon,
    hint: keys('I'),
    run: (e: Editor) => e.chain().focus().toggleItalic().run(),
  },
  {
    name: 'strike',
    label: 'Strikethrough',
    Icon: StrikethroughIcon,
    hint: keys('X', true),
    run: (e: Editor) => e.chain().focus().toggleStrike().run(),
  },
  {
    name: 'code',
    label: 'Code',
    Icon: CodeBracketIcon,
    hint: keys('E'),
    run: (e: Editor) => e.chain().focus().toggleCode().run(),
  },
  {
    name: LINK,
    label: 'Link',
    Icon: LinkIcon,
    hint: keys('U', true),
    run: 'link',
  },
  {
    name: 'bulletList',
    label: 'Bulleted list',
    Icon: ListBulletIcon,
    hint: '- and a space',
    run: (e: Editor) => e.chain().focus().toggleBulletList().run(),
  },
  {
    name: 'orderedList',
    label: 'Numbered list',
    Icon: NumberedListIcon,
    hint: '1. and a space',
    run: (e: Editor) => e.chain().focus().toggleOrderedList().run(),
  },
  {
    name: 'blockquote',
    label: 'Quote',
    Icon: ChevronRightIcon,
    hint: '> and a space',
    run: (e: Editor) => e.chain().focus().toggleBlockquote().run(),
  },
  {
    name: 'codeBlock',
    label: 'Block of code',
    Icon: CodeBracketSquareIcon,
    hint: '```',
    run: (e: Editor) => e.chain().focus().toggleCodeBlock().run(),
  },
] as const

/** Formatting for the message box it belongs to. Each button shows whether the caret is in that kind of text. */
export function Toolbar({
  editor,
  onLink,
  label = 'Formatting',
}: {
  editor: Editor
  /** Asks where a link leads. */
  onLink: () => void
  label?: string
}) {
  const on = useEditorState({
    editor,
    selector: ({ editor: now }) => TOOLS.map(tool => now.isActive(tool.name)),
  })
  return (
    <div
      role="toolbar"
      aria-label={label}
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto"
    >
      {TOOLS.map(({ name, label, Icon, hint, run }, i) => (
        <button
          key={name}
          type="button"
          className={`btn btn-ghost btn-xs btn-square shrink-0 pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${on[i] ? 'bg-base-300' : ''}`}
          aria-label={label}
          aria-pressed={on[i]}
          title={`${label} (${hint})`}
          // The box keeps the focus, and a phone its keyboard.
          onMouseDown={e => e.preventDefault()}
          onClick={() => {
            if (run !== 'link') run(editor)
            else if (!editor.isActive('codeBlock')) onLink()
          }}
        >
          <Icon aria-hidden="true" className="size-4" />
        </button>
      ))}
    </div>
  )
}

const OVER = { placement: 'top-start', offset: 6 } as const

/** The same buttons over the words that are selected. Not for touch, where the phone puts its own there. */
export function SelectionToolbar({ editor, onLink }: { editor: Editor; onLink: () => void }) {
  return (
    <BubbleMenu
      editor={editor}
      options={OVER}
      shouldShow={({ state, editor: now }) =>
        !state.selection.empty && now.isFocused && !now.isActive('codeBlock')
      }
      className="floating-tools surface-panel z-30 p-1"
    >
      <Toolbar editor={editor} onLink={onLink} label="Format the selection" />
    </BubbleMenu>
  )
}
