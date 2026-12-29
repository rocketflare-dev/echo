import type { BrowseChannel } from '@rocketflare/shared/channels/index'
import type { ReactNode } from 'react'

const LIST = 'divide-y divide-[color:var(--border-subtle)]'

/** A page of channels to join: ours, then the community ones under their own heading. */
export function ChannelGroups({
  items,
  children,
}: {
  items: BrowseChannel[]
  children: (channel: BrowseChannel) => ReactNode
}) {
  const ours = items.filter(c => !c.community)
  const community = items.filter(c => c.community)
  if (community.length === 0) return <ul className={LIST}>{ours.map(children)}</ul>
  return (
    <div className="space-y-4">
      {ours.length > 0 && (
        <section aria-label="Workspace channels">
          <h2 className="font-semibold text-sm">Workspace channels</h2>
          <ul className={LIST}>{ours.map(children)}</ul>
        </section>
      )}
      <section aria-label="Community channels">
        <h2 className="font-semibold text-sm">Community channels</h2>
        <p className="text-muted text-xs">People outside the workspace read and write these.</p>
        <ul className={LIST}>{community.map(children)}</ul>
      </section>
    </div>
  )
}
