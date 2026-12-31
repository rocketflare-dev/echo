/**
 * One app on a page of its own, to add it or to change it: `/settings/apps/{new,:appId}` for owners and admins, and
 * `/channels/:channelId/apps/{new,:appId}` for whoever manages that channel's.
 */
import {
  ConfirmModal,
  formatDate,
  formatDateTime,
  PageHeader,
  SkeletonRows,
  showToast,
  usePermissions,
} from '@rocketflare/kit-sdk/ui-kit'
import type { App, AppKey } from '@rocketflare/shared/apps/index'
import { type ReactNode, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { useChannel } from '../channels/hooks/useChannels'
import { AppForm } from './AppForm'
import { elsewhereWords } from './AppList'
import { KeyPanel } from './KeyPanel'
import { appCalls, useAppList, useChange, useChannelApps } from './useApps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'

/** Where the page was opened from, and goes back to. */
interface From {
  back: string
  trail: { label: string; to: string }[]
}

const Part = ({ title, children }: { title: string; children: ReactNode }) => (
  <section
    aria-label={title}
    className="max-w-2xl space-y-2 border-[color:var(--border-subtle)] border-t pt-4 text-sm"
  >
    <h2 className="font-medium">{title}</h2>
    {children}
  </section>
)

function KeyPart({ app, onKey }: { app: App; onKey: (made: AppKey) => void }) {
  const change = useChange()
  const [asking, setAsking] = useState(false)
  const make = async (keepOld: boolean) => {
    const made = await change.run(() => appCalls.newKey(app.id, keepOld))
    if (made) onKey(made.value)
  }
  return (
    <Part title="Key">
      <p>
        Ends in {app.keyHint}.
        {app.oldKeyUntil && ` The old key works until ${formatDateTime(app.oldKeyUntil)}.`}
      </p>
      {asking ? (
        <fieldset className="space-y-2">
          <legend className="pb-1">What happens to the old key?</legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON}
              disabled={change.busy}
              onClick={() => void make(false)}
            >
              It leaked: stop the old one now
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={change.busy}
              onClick={() => void make(true)}
            >
              Keep the old one for 24 hours
            </button>
            <button
              type="button"
              className={`${BUTTON} btn-ghost`}
              onClick={() => setAsking(false)}
            >
              Cancel
            </button>
          </div>
        </fieldset>
      ) : (
        <button type="button" className={BUTTON} onClick={() => setAsking(true)}>
          New key
        </button>
      )}
      {change.error && (
        <p role="alert" className="text-error">
          {change.error}
        </p>
      )}
    </Part>
  )
}

function StopPart({ app, channelId, back }: { app: App; channelId?: string; back: string }) {
  const change = useChange()
  const navigate = useNavigate()
  const [asking, setAsking] = useState<'take out' | 'revoke'>()
  const here = app.channels.find(one => one.id === channelId && one.canRemove)
  if (!here && !app.canRevoke) return null
  const done = async (call: () => Promise<unknown>) => {
    const made = await change.run(call)
    setAsking(undefined)
    if (made) navigate(back)
  }
  return (
    <Part title="Remove">
      {app.canRevoke && (
        <p>Revoking stops its key at once, in every channel. What it has posted stays.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {here && (
          <button type="button" className={BUTTON} onClick={() => setAsking('take out')}>
            Take out of this channel
          </button>
        )}
        {app.canRevoke && (
          <button type="button" className={BUTTON} onClick={() => setAsking('revoke')}>
            Revoke
          </button>
        )}
      </div>
      {change.error && (
        <p role="alert" className="text-error">
          {change.error}
        </p>
      )}
      <ConfirmModal
        isOpen={asking === 'take out'}
        title={`Take ${app.name} out of ${here?.name}?`}
        message="It can no longer post there. What it has posted stays."
        confirmText="Take out"
        confirmButtonClass="btn-error"
        isLoading={change.busy}
        onCancel={() => setAsking(undefined)}
        onConfirm={() => here && void done(() => appCalls.removeChannel(app.id, here.id))}
      />
      <ConfirmModal
        isOpen={asking === 'revoke'}
        title={`Revoke ${app.name}?`}
        message="Its key stops working at once, in every channel. What it has posted stays. This cannot be undone."
        confirmText="Revoke"
        confirmButtonClass="btn-error"
        isLoading={change.busy}
        onCancel={() => setAsking(undefined)}
        onConfirm={() => void done(() => appCalls.revoke(app.id))}
      />
    </Part>
  )
}

const Page = ({
  from,
  title,
  description,
  children,
}: {
  from: From
  title: string
  description?: string
  children: ReactNode
}) => (
  <div className="max-w-7xl space-y-6">
    <PageHeader
      title={title}
      description={description}
      breadcrumbs={[...from.trail, { label: title }]}
    />
    {children}
  </div>
)

function Changing({ app, from, channelId }: { app: App; from: From; channelId?: string }) {
  const navigate = useNavigate()
  const [made, setMade] = useState<AppKey>()
  const { can } = usePermissions()
  const by = app.addedBy ? (app.addedBy.name ?? 'Unnamed') : 'someone who has left'
  const last = app.lastPostedAt
    ? `Last posted ${formatDateTime(app.lastPostedAt)}.`
    : 'Never posted.'
  return (
    <Page
      from={from}
      title={app.name}
      description={`Added by ${by} on ${formatDate(app.createdAt)}. ${last}`}
    >
      {made ? (
        <KeyPanel key={made.key.slice(-4)} made={made} onDone={() => setMade(undefined)} />
      ) : (
        <>
          {app.elsewhere.map((one, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: nothing else tells them apart
            <p key={i} className="text-sm">
              {elsewhereWords(one.contact)}
            </p>
          ))}
          {!app.canEdit && (
            <p className="text-sm">
              You cannot change it: it posts in a channel whose apps you do not manage.
            </p>
          )}
          {app.canEdit && (
            <>
              <AppForm
                app={app}
                pickChannels={!channelId || can('manage', 'TenantMember')}
                onCancel={() => navigate(from.back)}
                onDone={() => {
                  showToast('Saved', 'success')
                  navigate(from.back)
                }}
              />
              {/* Its key is in the webhook on the fling: a new one would leave that posting nowhere. */}
              {app.service !== 'fling' && <KeyPart app={app} onKey={setMade} />}
            </>
          )}
          <StopPart app={app} channelId={channelId} back={from.back} />
        </>
      )}
    </Page>
  )
}

function Adding({
  from,
  channel,
}: {
  from: From
  channel?: { id: string; privately: boolean; outsiders: boolean }
}) {
  const navigate = useNavigate()
  const [made, setMade] = useState<AppKey>()
  return (
    <Page from={from} title={made ? made.app.name : 'Add an app'}>
      {made ? (
        <KeyPanel made={made} onDone={() => navigate(from.back)} />
      ) : (
        <AppForm channel={channel} onCancel={() => navigate(from.back)} onDone={setMade} />
      )}
    </Page>
  )
}

/** The lists' own answers: there is no other of one app. */
function Found({
  from,
  apps,
  channelId,
}: {
  from: From
  apps: {
    data?: { items: App[] }
    isPending: boolean
    isFetchedAfterMount: boolean
    refetch: () => unknown
  }
  channelId?: string
}) {
  const { appId } = useParams()
  const app = apps.data?.items.find(one => one.id === appId)
  if (app) return <Changing key={app.id} app={app} from={from} channelId={channelId} />
  if (apps.isPending || (apps.data && !apps.isFetchedAfterMount))
    return <SkeletonRows rows={5} className="p-6" />
  return (
    <Page from={from} title="App">
      <div role="alert" className="space-y-2 text-sm">
        <p>{apps.data ? 'This app is not here any more.' : 'The app did not load.'}</p>
        {apps.data ? (
          <Link to={from.back} className="link text-link">
            Back to the apps
          </Link>
        ) : (
          <button type="button" className={BUTTON} onClick={() => apps.refetch()}>
            Try again
          </button>
        )}
      </div>
    </Page>
  )
}

const SETTINGS: From = {
  back: '/settings?tab=apps',
  trail: [
    { label: 'Settings', to: '/settings' },
    { label: 'Apps', to: '/settings?tab=apps' },
  ],
}

function OfWorkspace() {
  const { appId } = useParams()
  const apps = useAppList()
  return appId ? <Found from={SETTINGS} apps={apps} /> : <Adding from={SETTINGS} />
}

function OfChannel({ channelId }: { channelId: string }) {
  const { appId } = useParams()
  const channel = useChannel(channelId).data
  const apps = useChannelApps(channelId)
  const back = `/channels/${channelId}/settings`
  const from: From = {
    back,
    trail: [
      { label: channel?.name ?? 'Channel', to: `/channels/${channelId}` },
      { label: 'Settings', to: back },
    ],
  }
  if (appId || !apps.data) return <Found from={from} apps={apps} channelId={channelId} />
  if (!channel) return <SkeletonRows rows={5} className="p-6" />
  if (!apps.data.canAdd)
    return (
      <Page from={from} title="Add an app">
        <p className="text-sm">You cannot add apps to this channel.</p>
      </Page>
    )
  return (
    <Adding
      from={from}
      channel={{
        id: channelId,
        privately: channel.kind === 'private',
        outsiders: apps.data.outsidersRead,
      }}
    />
  )
}

export default function AppPage() {
  const { channelId } = useParams()
  return channelId ? <OfChannel key={channelId} channelId={channelId} /> : <OfWorkspace />
}
