/** `/channels/:channelId/settings`, in the conversation's column. */
import { ArrowLeftIcon } from '@heroicons/react/24/outline'
import { FieldError, SettingToggle, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { type ChannelSettings, ECHO_CONTEXT_MAX } from '@rocketflare/shared/channel-settings/index'
import { CHANNEL_NAME_MAX, type Channel } from '@rocketflare/shared/channels/index'
import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { ChannelApps } from '../apps/ChannelApps'
import { CommunitySection } from '../community/CommunitySection'
import { FactsLine } from '../facts/FactsNotice'
import { ChannelPictureField } from './ChannelPictureField'
import { ColumnHeader } from './ColumnHeader'
import { useChannelSettings } from './hooks/useChannelSettings'
import { useChannel } from './hooks/useChannels'
import { useSettingsForm } from './hooks/useSettingsForm'
import { NotThere } from './NotThere'

const WHO_CHANGES = {
  public:
    'Only the person who created this channel, or a workspace owner or admin, can change the name, notes and picture.',
  private:
    'Only the person who created this channel can change the name and notes. If they have left, whoever has been in it longest can.',
}

function Frame({ channelId, children }: { channelId: string; children: ReactNode }) {
  return (
    <>
      <ColumnHeader>
        <Link
          to={`/channels/${channelId}`}
          className="btn btn-ghost btn-sm btn-square pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          aria-label="Back to channel"
          title="Back to channel"
        >
          <ArrowLeftIcon aria-hidden="true" className="h-4 w-4" />
        </Link>
        <h1 className="min-w-0 truncate text-base font-semibold">Channel settings</h1>
      </ColumnHeader>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <div className="max-w-xl space-y-6">{children}</div>
      </div>
    </>
  )
}

function Settings({
  settings,
  kind,
  community,
}: {
  settings: ChannelSettings
  kind: 'public' | 'private'
  community: boolean
}) {
  const echoOn = useNavGuard()({ domain: ASK_ECHO_ID })
  const form = useSettingsForm(settings)
  const { canEdit, canChangePicture, canSetStarting } = settings
  const canSave = canEdit || canSetStarting

  return (
    <>
      {!canEdit && (
        <p className="text-muted text-sm">
          {/* A community channel is changed by the private channel's rule. */}
          {WHO_CHANGES[community ? 'private' : kind]}
          {canChangePicture && ' As a workspace owner, you can change the picture.'}
        </p>
      )}
      <form className="space-y-4" onSubmit={form.submit} noValidate>
        <div>
          <label className="block text-sm font-medium">
            Name
            <input
              className="input input-bordered input-sm mt-1 block w-full pointer-coarse:min-h-11"
              value={form.values.name}
              maxLength={CHANNEL_NAME_MAX}
              readOnly={!canEdit}
              autoComplete="off"
              aria-invalid={form.nameError ? true : undefined}
              aria-describedby={form.nameError ? 'channel-name-error' : undefined}
              onChange={e => form.set('name', e.target.value)}
            />
          </label>
          <FieldError id="channel-name-error" message={form.nameError} />
        </div>
        {echoOn && (
          <div>
            <label htmlFor="channel-echo" className="block text-sm font-medium">
              What {ECHO_NAME} should know about this channel
            </label>
            <p id="channel-echo-hint" className="text-muted text-sm">
              Everyone in the channel can read this. It is used only when {ECHO_NAME} is asked here.
            </p>
            <textarea
              id="channel-echo"
              className="textarea textarea-bordered mt-1 block w-full"
              rows={5}
              maxLength={ECHO_CONTEXT_MAX}
              readOnly={!canEdit}
              placeholder={canEdit ? undefined : 'Nothing written yet.'}
              value={form.values.echoContext}
              aria-describedby={
                form.contextError ? 'channel-echo-hint channel-echo-error' : 'channel-echo-hint'
              }
              onChange={e => form.set('echoContext', e.target.value)}
            />
            <FieldError id="channel-echo-error" message={form.contextError} />
          </div>
        )}
        {kind === 'public' && !community && (
          <SettingToggle
            id="channel-starting"
            label="Starting channel"
            description={
              <>
                Everyone new to the workspace joins it. People already here are not added.
                {!canSetStarting && ' Only workspace owners and admins can change this.'}
              </>
            }
            checked={form.values.isStarting}
            disabled={!canSetStarting}
            onChange={on => form.set('isStarting', on)}
          />
        )}
        {canSave && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="btn btn-primary btn-sm pointer-coarse:min-h-11"
              disabled={!form.dirty || form.saving}
            >
              Save changes
            </button>
            <p role="status" className="text-sm">
              {form.saved ? 'Saved.' : ''}
            </p>
          </div>
        )}
        {form.refusal && (
          <p role="alert" className="text-error text-sm">
            {form.refusal}
          </p>
        )}
      </form>
      {!community && <FactsLine kind={kind} />}
      <ChannelPictureField settings={settings} />
      {community && <CommunitySection channelId={settings.id} />}
      <ChannelApps channelId={settings.id} privately={kind === 'private'} />
    </>
  )
}

function Loaded({ channel }: { channel: Channel & { kind: 'public' | 'private' } }) {
  const settings = useChannelSettings(channel.id, true)
  if (settings.data === null) return <NotThere />
  // Nothing held from before is drawn until the server has said it may still be read.
  const data = settings.isFetchedAfterMount ? settings.data : undefined
  return (
    <Frame channelId={channel.id}>
      {data ? (
        <Settings settings={data} kind={channel.kind} community={channel.community === true} />
      ) : settings.isError ? (
        <Failed message={settings.error.message} retry={() => settings.refetch()} />
      ) : (
        <SkeletonRows />
      )}
    </Frame>
  )
}

function Failed({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div role="alert" className="space-y-2 text-sm">
      <p>{message}</p>
      <button type="button" className="btn btn-sm pointer-coarse:min-h-11" onClick={retry}>
        Try again
      </button>
    </div>
  )
}

/** Give it `key={channelId}`: what is typed is per channel. */
export function ChannelSettingsView({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId)
  // A direct message, Ask Echo's included, has no settings.
  if (channel.data === null || channel.data?.kind === 'dm') return <NotThere />
  if (channel.data) return <Loaded channel={{ ...channel.data, kind: channel.data.kind }} />
  return (
    <Frame channelId={channelId}>
      {channel.isError ? (
        <Failed message={channel.error.message} retry={() => channel.refetch()} />
      ) : (
        <SkeletonRows />
      )}
    </Frame>
  )
}
