import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { CHANNEL_MENTION_OPEN_MAX } from '@rocketflare/shared/mentions/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import {
  type ComponentProps,
  type RefObject,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useChannelMembers, usePeople } from '../channels/hooks/useChannels'
import { personName } from '../channels/names'
import { EchoAvatar } from '../echo/EchoIdentity'
import { type Draft, editDraft, insertMention, mentionQuery, typedEcho } from './draft'

const SHOWN = 8

interface Option {
  target: string
  label: string
  detail: string | null
  disabled: boolean
}

const ECHO_OPTION: Option = {
  target: 'echo',
  label: ECHO_NAME,
  detail: 'Assistant: answers here from past conversations',
  disabled: false,
}

/** What of a channel decides who can be named in it. */
export type MentionChannel = Pick<Channel, 'id' | 'kind' | 'canMentionChannel' | 'withEcho'>

/** Who `@words` could mean: Echo, then people, those in the channel first, then `@channel`. */
function useOptions(
  channel: MentionChannel,
  q: string | null,
  echo: boolean
): { options: Option[]; loading: boolean } {
  const { user } = useAuth()
  const open = q !== null
  const members = useChannelMembers(channel.id, open)
  const people = usePeople(q ?? '', open)
  if (q === null) return { options: [], loading: false }

  const wanted = q.toLowerCase()
  // Everyone is matched here too: until the server answers, `people` holds the last letter's answer,
  // and Enter would pick someone who was not typed.
  const matches = (p: { id: string; name: string | null; email: string }) =>
    p.id !== user?.id && `${p.name ?? ''} ${p.email}`.toLowerCase().includes(wanted)
  const memberIds = new Set((members.data?.items ?? []).map(p => p.id))
  const inChannel = (members.data?.items ?? []).filter(matches)
  const outside = members.data
    ? (people.data?.items ?? []).filter(p => !memberIds.has(p.id) && matches(p))
    : []
  const options: Option[] = [
    ...inChannel.map(p => ({ person: p, note: null })),
    ...outside.map(p => ({ person: p, note: 'not in this channel' })),
  ]
    .slice(0, SHOWN)
    .map(({ person, note }) => ({
      target: person.id,
      label: personName(person),
      // The address tells two people of one name apart.
      detail: note ? `${person.email}, ${note}` : person.email,
      disabled: false,
    }))
  if (echo && ECHO_NAME.toLowerCase().startsWith(wanted)) options.unshift(ECHO_OPTION)
  if (channel.kind !== 'dm' && 'channel'.startsWith(wanted))
    options.push({
      target: 'channel',
      label: 'channel',
      detail: channel.canMentionChannel
        ? 'Everyone in this channel'
        : `In a channel of more than ${CHANNEL_MENTION_OPEN_MAX} people, only its creator, owners and admins can use it`,
      disabled: !channel.canMentionChannel,
    })
  return { options, loading: members.isFetching || people.isFetching }
}

type TextareaProps = Omit<ComponentProps<'textarea'>, 'value' | 'onChange' | 'ref'>

/** A message box that offers people after `@` (a combobox with a list). */
export function MentionInput({
  channel,
  draft,
  onDraft,
  inputRef,
  insertRef,
  below = false,
  asksEcho = false,
  onKeyDown,
  ...props
}: TextareaProps & {
  channel: MentionChannel
  draft: Draft
  onDraft: (draft: Draft) => void
  inputRef: RefObject<HTMLTextAreaElement | null>
  /** Puts text where the caret was, for a button beside the box, and goes on typing after it. */
  insertRef?: RefObject<((added: string) => void) | null>
  /** Open the list under the box instead of over it. */
  below?: boolean
  /** A new message can ask Echo; an edit asks nothing. */
  asksEcho?: boolean
}) {
  // Off where the workspace has turned Ask Echo off (Settings, Domains).
  const echoOn = useNavGuard()({ domain: ASK_ECHO_ID })
  const echo = asksEcho && echoOn && !channel.withEcho
  const listId = useId()
  const [caret, setCaret] = useState<number | null>(null)
  /** Whom the arrows moved to, by id: the list can change under them. */
  const [active, setActive] = useState<string | null>(null)
  /** Where the `@` was that Esc closed the list for. */
  const [dismissed, setDismissed] = useState<number | null>(null)
  const nextCaret = useRef<number | null>(null)

  const query = caret === null ? null : mentionQuery(draft, caret)
  // Nobody to mention in the conversation with Echo: everything said there asks it.
  const shown = query && query.from !== dismissed && !channel.withEcho ? query : null
  const { options, loading } = useOptions(channel, shown?.q ?? null, echo)
  const open = options.length > 0
  const at = Math.max(
    0,
    options.findIndex(option => option.target === active)
  )

  useLayoutEffect(() => {
    if (nextCaret.current === null) return
    inputRef.current?.setSelectionRange(nextCaret.current, nextCaret.current)
    nextCaret.current = null
  })

  useImperativeHandle(insertRef, () => (added: string) => {
    const from = inputRef.current?.selectionStart ?? draft.text.length
    const to = inputRef.current?.selectionEnd ?? from
    const before = draft.text.slice(0, from)
    // An `@` right after a word is an address, not a mention.
    const words = added === '@' && /\S$/.test(before) ? ' @' : added
    const end = from + words.length
    onDraft(editDraft(draft, before + words + draft.text.slice(to), end))
    setDismissed(null)
    // A frame later: a picker that is closing hands the focus back to its button first.
    requestAnimationFrame(() => {
      inputRef.current?.focus()
      inputRef.current?.setSelectionRange(end, end)
      setCaret(end)
    })
  })

  const pick = (option: Option | undefined) => {
    if (!option || option.disabled || !shown || caret === null) return
    const next = insertMention(draft, shown.from, caret, option.target, option.label)
    onDraft(next.draft)
    nextCaret.current = next.caret
    setCaret(next.caret)
    setActive(null)
    inputRef.current?.focus()
  }

  return (
    <div className="relative min-w-0 flex-1">
      <textarea
        {...props}
        ref={inputRef}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${at}` : undefined}
        maxLength={MESSAGE_BODY_MAX}
        value={draft.text}
        onChange={e => {
          const { value, selectionStart } = e.target
          const next = editDraft(draft, value, selectionStart)
          const typed = echo && value.length === draft.text.length + 1
          onDraft(typed ? typedEcho(next, selectionStart, dismissed) : next)
          setCaret(e.target.selectionStart)
          setActive(null)
          if (!e.target.value.includes('@')) setDismissed(null)
        }}
        onSelect={e => setCaret(e.currentTarget.selectionStart)}
        onBlur={() => setCaret(null)}
        onKeyDown={e => {
          if (open && !e.nativeEvent.isComposing) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const step = e.key === 'ArrowDown' ? 1 : -1
              setActive(options[(at + step + options.length) % options.length]?.target ?? null)
              return
            }
            if ((e.key === 'Enter' && !e.shiftKey) || (e.key === 'Tab' && !e.shiftKey)) {
              e.preventDefault()
              pick(options[at])
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setDismissed(shown?.from ?? null)
              return
            }
          }
          // Still looking for the name: sending now would send it as plain text.
          if (shown?.q && loading && !open && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            return
          }
          onKeyDown?.(e)
        }}
      />
      {open && (
        <div
          id={listId}
          role="listbox"
          aria-label="People to mention"
          className={`surface-panel absolute left-0 z-20 max-h-60 w-full max-w-sm overflow-y-auto p-1 ${
            below ? 'top-full' : 'bottom-full mb-1'
          }`}
        >
          {options.map((option, i) => (
            <div
              key={option.target}
              id={`${listId}-${i}`}
              role="option"
              tabIndex={-1}
              aria-selected={i === at}
              aria-disabled={option.disabled || undefined}
              className={`cursor-pointer rounded-md px-2 py-1 text-sm pointer-coarse:min-h-11 ${
                i === at ? 'bg-base-300' : ''
              }`}
              // Before the box loses focus.
              onMouseDown={e => {
                e.preventDefault()
                pick(option)
              }}
            >
              {option.target === 'echo' && (
                <span className="mr-1 inline-flex align-middle">
                  <EchoAvatar />
                </span>
              )}
              <span className={option.disabled ? 'text-muted' : 'font-medium'}>
                @{option.label}
              </span>
              {option.detail && <span className="block text-muted text-xs">{option.detail}</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
