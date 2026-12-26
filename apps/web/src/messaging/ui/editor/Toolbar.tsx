import {
  BoldIcon,
  ChevronRightIcon,
  CodeBracketIcon,
  CodeBracketSquareIcon,
  ItalicIcon,
  ListBulletIcon,
  NumberedListIcon,
  StrikethroughIcon,
} from '@heroicons/react/24/outline'
import { type Editor, useEditorState } from '@tiptap/react'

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
export function Toolbar({ editor }: { editor: Editor }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: now }) => TOOLS.map(tool => now.isActive(tool.name)),
  })
  return (
    <div
      role="toolbar"
      aria-label="Formatting"
      className="flex items-center gap-0.5 overflow-x-auto"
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
          onClick={() => run(editor)}
        >
          <Icon aria-hidden="true" className="size-4" />
        </button>
      ))}
    </div>
  )
}
