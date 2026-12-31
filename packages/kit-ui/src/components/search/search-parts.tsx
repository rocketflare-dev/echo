/** What the palette and the search page draw the same way: a match marked, a thing's icon, a day. */
import {
  ArrowRightIcon,
  ChatBubbleLeftIcon,
  ChatBubbleLeftRightIcon,
  CpuChipIcon,
  CubeIcon,
  DocumentTextIcon,
  HashtagIcon,
  LightBulbIcon,
  PaperClipIcon,
  UserIcon,
} from '@heroicons/react/24/outline'
import { SEARCH_KIND, type SearchFind } from '@rocketflare/kit-contracts/search'
import { type ComponentType, useMemo } from 'react'
import { formatDate } from '../../display/format'
import { highlightMatches } from '../documents/highlight'
import { useUiExtensions } from '../plugins/plugin-extensions'

/** Chat with the words in its message box; the person sends them. */
export const askInChatPath = (q: string) => `/chat?${new URLSearchParams({ q })}`
export const searchPagePath = (q: string) => `/search?${new URLSearchParams({ q })}`

type KindIcon = ComponentType<{ className?: string }>

const ICONS: Record<string, KindIcon> = {
  [SEARCH_KIND.record]: CubeIcon,
  [SEARCH_KIND.fact]: LightBulbIcon,
  [SEARCH_KIND.document]: DocumentTextIcon,
  [SEARCH_KIND.person]: UserIcon,
  [SEARCH_KIND.agent]: CpuChipIcon,
  [SEARCH_KIND.chat]: ChatBubbleLeftRightIcon,
  page: ArrowRightIcon,
  // App edit (Echo): what messaging finds.
  'messaging.channel': HashtagIcon,
  'messaging.message': ChatBubbleLeftIcon,
  'messaging.file': PaperClipIcon,
}

/**
 * App edit (Echo): the icon of a kind, a unit's own from its UI extension `search.icons`
 * (`{ kind, icon }`). A unit's kind without one is drawn as a record.
 */
export function useKindIcon(): (kind: string) => KindIcon {
  const given = useUiExtensions('search.icons') as readonly { kind: string; icon: KindIcon }[]
  return kind => given.find(g => g.kind === kind)?.icon ?? ICONS[kind] ?? CubeIcon
}

/** The query's words as `<mark>` nodes: never `dangerouslySetInnerHTML` over uploaded text. */
export function Marked({ text, query }: { text: string; query: string }) {
  const segments = useMemo(() => highlightMatches(text, query), [text, query])
  return (
    <>
      {segments.map((segment, i) =>
        segment.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: segments are positional, not identified
          <mark key={i} className="bg-warning/40 text-inherit rounded-sm">
            {segment.text}
          </mark>
        ) : (
          segment.text
        )
      )}
    </>
  )
}

/** A calendar day is stored as midnight UTC, which is the day before in the Americas. */
export const dayLabel = (day: Date) =>
  formatDate(new Date(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate()))

const CALENDAR_KINDS: readonly string[] = [SEARCH_KIND.document, SEARCH_KIND.fact]

/** What stands at the end of a found thing's row: its sort, and the day that matters to it. */
export function findNote(kind: string, find: SearchFind): string | null {
  const date =
    find.date && (CALENDAR_KINDS.includes(kind) ? dayLabel(find.date) : formatDate(find.date))
  return [find.label, date].filter(Boolean).join(', ') || null
}

/** "People", "People and Agents", "People, Agents and Tickets". */
export function listWords(words: readonly string[]): string {
  return words.length < 2
    ? (words[0] ?? '')
    : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`
}
