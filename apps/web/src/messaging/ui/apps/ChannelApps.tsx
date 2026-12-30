/** "Apps", in a channel's settings: everyone who reads the channel sees them, `canAdd` adds one. */
import { SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { Link } from 'react-router'
import { useIsGuest } from '../guests/useIsGuest'
import { AppList } from './AppList'
import { OUTSIDERS_NOTE } from './notes'
import { useChannelApps } from './useApps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

function Apps({ channelId }: { channelId: string }) {
  const apps = useChannelApps(channelId)
  const pages = `/channels/${channelId}/apps`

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
              <AppList apps={apps.data.items} base={pages} channelId={channelId} />
            </>
          )}
          {apps.data.canAdd && (
            <Link to={`${pages}/new`} className={BUTTON}>
              Add app
            </Link>
          )}
        </>
      )}
    </section>
  )
}

/** A guest is shown nothing, and nothing is asked for them. */
export function ChannelApps(props: { channelId: string }) {
  return useIsGuest() ? null : <Apps {...props} />
}
