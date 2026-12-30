/** One app: where it posts, who added it, and what the reader may change. */
import { XMarkIcon } from '@heroicons/react/24/outline'
import { ConfirmModal, formatDate, formatDateTime } from '@rocketflare/kit-sdk/ui-kit'
import type { App, AppKey } from '@rocketflare/shared/apps/index'
import { APP_SERVICES } from '@rocketflare/shared/apps/services'
import { useState } from 'react'
import { Link } from 'react-router'
import { ChannelIcon } from '../channels/ChannelIcon'
import { PersonAvatar } from '../people/PersonAvatar'
import { AppForm } from './AppForm'
import { ChannelChoices, type Choice } from './ChannelChoices'
import { ChannelNotes } from './notes'
import { eventLabels } from './services'
import { appCalls, useChange } from './useApps'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'
const LINK = 'link text-link pointer-coarse:inline-flex pointer-coarse:min-h-11 items-center'

type Channel = App['channels'][number]

const elsewhereWords = (contact: App['elsewhere'][number]['contact']) =>
  `Posts in a private channel you’re not in.${contact ? ` Ask ${contact.name ?? 'whoever added it there'} about it.` : ''}`

/** Choose a channel, read who will see it, then add. */
function AddToChannel({ app, onDone }: { app: App; onDone: () => void }) {
  const change = useChange()
  const [chosen, setChosen] = useState<Choice>()
  return (
    <div className="max-w-sm space-y-2">
      <ChannelChoices
        chosen={chosen ? [chosen] : []}
        leaveOut={app.channels.map(one => one.id)}
        onChoose={(one, on) => setChosen(on ? one : undefined)}
      />
      <ChannelNotes privately={chosen?.kind === 'private'} outsiders={chosen?.outsiders === true} />
      <div className="flex gap-2">
        <button
          type="button"
          className={`${BUTTON} btn-primary`}
          disabled={!chosen || change.busy}
          onClick={async () => {
            if (chosen && (await change.run(() => appCalls.addChannel(app.id, chosen.id)))) onDone()
          }}
        >
          Add
        </button>
        <button type="button" className={`${BUTTON} btn-ghost`} onClick={onDone}>
          Cancel
        </button>
      </div>
      {change.error && (
        <p role="alert" className="text-error text-sm">
          {change.error}
        </p>
      )}
    </div>
  )
}

export function AppRow({
  app,
  channelId,
  onKey,
}: {
  app: App
  /** In one channel's settings: only taking it out of that channel is offered, and channels are not added. */
  channelId?: string
  onKey: (made: AppKey) => void
}) {
  const change = useChange()
  const [doing, setDoing] = useState<'edit' | 'key' | 'channel'>()
  const [removing, setRemoving] = useState<Channel>()
  const [revoking, setRevoking] = useState(false)
  const here = app.channels.find(one => one.id === channelId)
  const close = () => {
    setDoing(undefined)
    change.reset()
  }

  const newKey = async (keepOld: boolean) => {
    const made = await change.run(() => appCalls.newKey(app.id, keepOld))
    if (!made) return
    close()
    onKey(made.value)
  }

  return (
    <li aria-label={app.name} className="space-y-2 py-3 text-sm">
      <div className="flex items-start gap-2">
        <PersonAvatar
          person={{ id: app.id, name: app.name, avatarUrl: app.pictureUrl }}
          size="sm"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <p className="break-words font-semibold">{app.name}</p>
          {app.service && (
            <p>
              For {APP_SERVICES[app.service].name}:{' '}
              {eventLabels(app.service, app.events).join(', ')}.
            </p>
          )}
          {!channelId && (
            <>
              {app.channels.length > 0 && (
                <ul aria-label={`Channels of ${app.name}`} className="flex flex-wrap gap-x-3">
                  {app.channels.map(one => (
                    <li key={one.id} className="flex items-center gap-1">
                      <ChannelIcon kind={one.kind} />
                      <Link to={`/channels/${one.id}`} className={LINK}>
                        {one.name}
                      </Link>
                      {one.canRemove && (
                        <button
                          type="button"
                          className="btn btn-ghost btn-xs btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
                          aria-label={`Take ${app.name} out of ${one.name}`}
                          title="Take out of this channel"
                          onClick={() => setRemoving(one)}
                        >
                          <XMarkIcon aria-hidden="true" className="size-4" />
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {app.elsewhere.map((one, i) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: nothing else tells them apart
                <p key={i}>{elsewhereWords(one.contact)}</p>
              ))}
              {app.channels.length + app.elsewhere.length === 0 && <p>In no channel.</p>}
            </>
          )}
          {app.mayNotify && <p>May notify everyone in the channel.</p>}
          <p className="text-muted text-xs">
            Added by {app.addedBy ? (app.addedBy.name ?? 'Unnamed') : 'someone who has left'} on{' '}
            {formatDate(app.createdAt)}.{' '}
            {app.lastPostedAt
              ? `Last posted ${formatDateTime(app.lastPostedAt)}.`
              : 'Never posted.'}{' '}
            Key ends in {app.keyHint}.
            {app.oldKeyUntil && ` The old key works until ${formatDateTime(app.oldKeyUntil)}.`}
          </p>
        </div>
      </div>

      {doing === 'edit' ? (
        <AppForm app={app} onDone={close} onCancel={close} />
      ) : doing === 'channel' ? (
        <AddToChannel app={app} onDone={close} />
      ) : doing === 'key' ? (
        <fieldset className="space-y-2">
          <legend className="pb-1 font-medium">What happens to the old key?</legend>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={BUTTON}
              disabled={change.busy}
              onClick={() => void newKey(false)}
            >
              It leaked: stop the old one now
            </button>
            <button
              type="button"
              className={BUTTON}
              disabled={change.busy}
              onClick={() => void newKey(true)}
            >
              Keep the old one for 24 hours
            </button>
            <button type="button" className={`${BUTTON} btn-ghost`} onClick={close}>
              Cancel
            </button>
          </div>
        </fieldset>
      ) : (
        <div className="flex flex-wrap gap-2">
          {app.canEdit && (
            <>
              <button type="button" className={BUTTON} onClick={() => setDoing('edit')}>
                Edit
              </button>
              {!channelId && (
                <button type="button" className={BUTTON} onClick={() => setDoing('channel')}>
                  Add to a channel
                </button>
              )}
              <button type="button" className={BUTTON} onClick={() => setDoing('key')}>
                New key
              </button>
            </>
          )}
          {here?.canRemove && (
            <button type="button" className={BUTTON} onClick={() => setRemoving(here)}>
              Take out of this channel
            </button>
          )}
          {app.canRevoke && (
            <button type="button" className={BUTTON} onClick={() => setRevoking(true)}>
              Revoke
            </button>
          )}
        </div>
      )}
      {change.error && (
        <p role="alert" className="text-error">
          {change.error}
        </p>
      )}

      <ConfirmModal
        isOpen={removing !== undefined}
        title={`Take ${app.name} out of ${removing?.name}?`}
        message="It can no longer post there. What it has posted stays."
        confirmText="Take out"
        confirmButtonClass="btn-error"
        isLoading={change.busy}
        onCancel={() => setRemoving(undefined)}
        onConfirm={async () => {
          if (removing) await change.run(() => appCalls.removeChannel(app.id, removing.id))
          setRemoving(undefined)
        }}
      />
      <ConfirmModal
        isOpen={revoking}
        title={`Revoke ${app.name}?`}
        message="Its key stops working at once, in every channel. What it has posted stays. This cannot be undone."
        confirmText="Revoke"
        confirmButtonClass="btn-error"
        isLoading={change.busy}
        onCancel={() => setRevoking(false)}
        onConfirm={async () => {
          await change.run(() => appCalls.revoke(app.id))
          setRevoking(false)
        }}
      />
    </li>
  )
}
