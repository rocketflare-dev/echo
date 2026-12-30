/** "Apps", in a channel's settings: everyone who reads the channel sees them, `canAdd` adds one. */
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import type { AppKey } from '@rocketflare/shared/apps/index'
import { useState } from 'react'
import { useIsGuest } from '../guests/useIsGuest'
import { AppForm } from './AppForm'
import { AppRow } from './AppRow'
import { KeyPanel } from './KeyPanel'
import { OUTSIDERS_NOTE } from './notes'
import { useChannelApps } from './useApps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function Apps({ channelId, privately }: { channelId: string; privately: boolean }) {
  const apps = useChannelApps(channelId)
  const [adding, setAdding] = useState(false)
  const [made, setMade] = useState<AppKey>()

  return (
    <section aria-labelledby="channel-apps-title" className="space-y-2">
      <h2 id="channel-apps-title" className="font-medium text-sm">
        Apps
      </h2>
      {apps.isPending ? (
        <SkeletonRows rows={2} />
      ) : !apps.data ? (
        // No alert: the page is the channel's settings, and this is one part of it.
        <div role="status" className="space-y-2 text-sm">
          <p>The apps did not load.</p>
          <button type="button" className={BUTTON} onClick={() => apps.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {apps.data.items.length === 0 ? (
            <p className="text-muted text-sm">No app posts here.</p>
          ) : (
            <>
              {apps.data.outsidersRead && <p className="text-sm">{OUTSIDERS_NOTE}</p>}
              <ul aria-label="Apps" className="divide-y divide-[color:var(--border-subtle)]">
                {apps.data.items.map(app => (
                  <AppRow key={app.id} app={app} channelId={channelId} onKey={setMade} />
                ))}
              </ul>
            </>
          )}
          {made ? (
            <KeyPanel key={made.key.slice(-4)} made={made} onDone={() => setMade(undefined)} />
          ) : adding ? (
            <AppForm
              channel={{ id: channelId, privately, outsiders: apps.data.outsidersRead }}
              onCancel={() => setAdding(false)}
              onDone={key => {
                setAdding(false)
                setMade(key)
              }}
            />
          ) : (
            apps.data.canAdd && (
              <button type="button" className={BUTTON} onClick={() => setAdding(true)}>
                Add app
              </button>
            )
          )}
        </>
      )}
    </section>
  )
}

/** A guest is shown nothing, and nothing is asked for them. */
export function ChannelApps(props: { channelId: string; privately: boolean }) {
  return useIsGuest() ? null : <Apps {...props} />
}
