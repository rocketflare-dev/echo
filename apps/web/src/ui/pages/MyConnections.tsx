/**
 * The reader's own accounts, at the services the organisation allows and the AI tool connections it lets them link
 * to: a group of the account page's nav (`Profile.tsx`), one item each. Each person connects and turns off only their
 * own; an organisation's accounts stay under Settings. `/my-connections`, the kit's page for them, leads there.
 */
import { LinkIcon } from '@heroicons/react/24/outline'
import {
  IntegrationCards,
  IntegrationMark,
  Outcome,
  useRedirectOutcome,
} from '@rocketflare/kit-ui/components/integrations/IntegrationCards'
import { McpServerCard } from '@rocketflare/kit-ui/components/integrations/McpServerCard'
import {
  EmptyState,
  SectionPanelSkeleton,
  type TabConfig,
} from '@rocketflare/kit-ui/components/shared'
import { type MyConnectionItem, useMyConnections } from '@rocketflare/kit-ui/hooks/useMyConnections'
import { Navigate, useSearchParams } from 'react-router'

const GROUP = 'My connections'
const NONE = 'connections'
const pathOf = (id: string) => `/profile?tab=${encodeURIComponent(id)}`

function AiToolCard({ item }: { item: MyConnectionItem }) {
  const { outcome, dismiss } = useRedirectOutcome()
  return (
    <div className="space-y-4">
      <Outcome
        connectedName={outcome.connected ? item.title : null}
        error={outcome.error}
        onDismiss={dismiss}
      />
      <ul className="space-y-3">
        <McpServerCard serverId={item.refId} scope="mine" returnTo={pathOf(item.id)} />
      </ul>
    </div>
  )
}

/** The nav items, for someone who may open them (`MY_CONNECTIONS_GUARD`). */
export function useConnectionTabs(): {
  tabs: (TabConfig & { group: string })[]
  isLoading: boolean
} {
  const { items, isLoading } = useMyConnections()
  if (isLoading) return { tabs: [], isLoading }
  if (items.length === 0)
    return {
      isLoading,
      tabs: [
        {
          id: NONE,
          label: 'Services',
          icon: <LinkIcon className="w-4 h-4" />,
          group: GROUP,
          content: (
            <EmptyState
              icon={LinkIcon}
              message="Nothing to connect yet"
              description="When your administrator allows it, the accounts you can connect appear here."
            />
          ),
        },
      ],
    }
  return {
    isLoading,
    tabs: items.map(item => ({
      id: item.id,
      label: item.title,
      icon: <IntegrationMark title={item.title} iconUrl={item.iconUrl} small />,
      badge: item.attention ? (
        <>
          <span className="sr-only">, needs connecting</span>
          <span aria-hidden className="size-2 shrink-0 rounded-full bg-warning" />
        </>
      ) : undefined,
      content:
        item.kind === 'service' ? (
          <IntegrationCards scope="mine" only={item.refId} returnTo={pathOf(item.id)} />
        ) : (
          <AiToolCard item={item} />
        ),
      group: GROUP,
    })),
  }
}

/** `/my-connections`: to the item asked for, else the first with something to do. A sign-in's outcome goes along. */
export default function MyConnections() {
  const [params] = useSearchParams()
  const { landing, isLoading } = useMyConnections()
  if (isLoading) return <SectionPanelSkeleton rows={3} />
  const next = new URLSearchParams(params)
  if (!next.has('tab')) next.set('tab', landing ?? NONE)
  return <Navigate to={`/profile?${next}`} replace />
}
