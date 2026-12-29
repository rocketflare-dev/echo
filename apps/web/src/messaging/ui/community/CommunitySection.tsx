/** "Community page", in a community channel's settings. */
import { ArrowTopRightOnSquareIcon, ClipboardIcon } from '@heroicons/react/24/outline'
import { FieldError, SettingToggle, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import {
  COMMUNITY_ABOUT_MAX,
  type CommunitySettings,
  type UpdateCommunity,
} from '@rocketflare/shared/community/index'
import { type FormEvent, useState } from 'react'
import { useCommunitySettings, useUpdateCommunity } from './useCommunity'

const BUTTON = 'btn btn-sm gap-1 pointer-coarse:min-h-11'

function PageAddress({ url }: { url: string }) {
  const [said, setSaid] = useState('')
  const copy = () =>
    navigator.clipboard.writeText(url).then(
      () => setSaid('Copied.'),
      () => setSaid('Not copied. Select the address and copy it.')
    )
  return (
    <div className="space-y-1">
      <p className="font-medium text-sm">Page address</p>
      <p className="select-all break-all text-sm">{url}</p>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={BUTTON} onClick={copy}>
          <ClipboardIcon aria-hidden="true" className="h-4 w-4" />
          Copy
        </button>
        <a className={BUTTON} href={url} target="_blank" rel="noreferrer">
          <ArrowTopRightOnSquareIcon aria-hidden="true" className="h-4 w-4" />
          Open
        </a>
        <p role="status" className="text-sm">
          {said}
        </p>
      </div>
      <p className="text-muted text-sm">
        People sign up and sign in there. Put it on your website. It cannot be changed.
      </p>
    </div>
  )
}

function Page({ channelId, settings }: { channelId: string; settings: CommunitySettings }) {
  const update = useUpdateCommunity(channelId)
  // Only what has been touched is held; the rest follows what the server says.
  const [typed, setTyped] = useState<string>()
  const [chosen, setChosen] = useState<boolean>()
  const [saved, setSaved] = useState(false)
  const about = typed ?? settings.about
  const open = chosen ?? settings.open
  const change: UpdateCommunity = {
    ...(about.trim() !== settings.about && { about: about.trim() }),
    ...(open !== settings.open && { open }),
  }
  const dirty = Object.keys(change).length > 0
  const full = settings.people >= settings.maxPeople

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!dirty) return
    update.mutate(change, {
      onSuccess: () => {
        // What was typed while it saved stays.
        setTyped(now => (now === typed ? undefined : now))
        setChosen(now => (now === chosen ? undefined : now))
        setSaved(true)
      },
    })
  }

  return (
    <>
      <p className="text-sm">
        <span className="tabular-nums">
          {settings.people} of {settings.maxPeople} people
        </span>
        {full && '. It is full: nobody new can join.'}
      </p>
      <PageAddress url={settings.pageUrl} />
      {!settings.canEdit && (
        <p className="text-muted text-sm">Only workspace owners and admins can change this page.</p>
      )}
      <form className="space-y-4" onSubmit={submit} noValidate>
        <div>
          <label htmlFor="community-about" className="block font-medium text-sm">
            Description on the page
          </label>
          <textarea
            id="community-about"
            className="textarea textarea-bordered mt-1 block w-full"
            rows={3}
            maxLength={COMMUNITY_ABOUT_MAX}
            readOnly={!settings.canEdit}
            placeholder={settings.canEdit ? undefined : 'Nothing written yet.'}
            aria-describedby="community-about-count"
            value={about}
            onChange={e => {
              setTyped(e.target.value)
              setSaved(false)
            }}
          />
          <p id="community-about-count" className="text-muted text-xs tabular-nums">
            {about.length} of {COMMUNITY_ABOUT_MAX} characters
          </p>
        </div>
        <SettingToggle
          id="community-open"
          label="Open to new people"
          description="Closed, people already in it still sign in from the page, and nobody new joins."
          checked={open}
          disabled={!settings.canEdit}
          onChange={on => {
            setChosen(on)
            setSaved(false)
          }}
        />
        {settings.canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="btn btn-primary btn-sm pointer-coarse:min-h-11"
              disabled={!dirty || update.isPending}
            >
              Save page
            </button>
            <p role="status" className="text-sm">
              {saved && !dirty ? 'Saved.' : ''}
            </p>
          </div>
        )}
        <FieldError id="community-error" message={update.error?.message} />
      </form>
    </>
  )
}

export function CommunitySection({ channelId }: { channelId: string }) {
  const settings = useCommunitySettings(channelId)
  return (
    <section
      aria-labelledby="community-page"
      className="space-y-4 border-[color:var(--border-subtle)] border-t pt-4"
    >
      <h2 id="community-page" className="font-semibold text-base">
        Community page
      </h2>
      {settings.data ? (
        <Page channelId={channelId} settings={settings.data} />
      ) : settings.isError ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>{settings.error.message}</p>
          <button type="button" className={BUTTON} onClick={() => settings.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <SkeletonRows />
      )}
    </section>
  )
}
