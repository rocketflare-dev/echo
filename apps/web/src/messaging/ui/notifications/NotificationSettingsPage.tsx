/** `/notification-settings`: this browser, and the quiet hours that hold for every device. */
import {
  FieldError,
  fieldErrorFor,
  PageHeader,
  SectionPanel,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import {
  type QuietHours,
  updateNotificationSettingsSchema,
} from '@rocketflare/shared/notifications/index'
import { useState } from 'react'
import { hiddenBy } from './push'
import {
  type PushState,
  useNotificationSettings,
  useSaveNotificationSettings,
  useTestDevice,
  useThisBrowser,
} from './useNotifications'

const SAYS: Record<Exclude<PushState, 'loading' | 'ios'>, string> = {
  on: 'On. This browser shows a notification when Echo is not on screen.',
  desktop:
    "On. The app shows a notification when its window isn't in front. Not seeing any? Allow Echo in your computer's notification settings.",
  off: 'Off in this browser.',
  blocked:
    "Blocked in your browser's settings. Allow notifications for this site there, then come back.",
  unsupported: "Not supported: this browser can't show notifications.",
  'no-server': "This server can't send notifications.",
}

/** Tells a notification that never came from one the computer hides. */
function TestThisBrowser() {
  const test = useTestDevice()
  return (
    <div className="mt-3 space-y-2 border-[color:var(--border-subtle)] border-t pt-3 text-sm">
      <p className="text-muted">
        Echo stays quiet about a conversation you have open on screen, even beside another window.
      </p>
      <button
        type="button"
        className="btn btn-outline btn-sm pointer-coarse:min-h-11"
        disabled={test.isPending}
        onClick={() => test.mutate()}
      >
        {test.isPending ? 'Sending a test…' : 'Send a test notification'}
      </button>
      <div role="status" className="space-y-1">
        {!test.isPending && test.data === true && (
          <>
            <p className="font-medium">It reached this browser.</p>
            <p>Didn't see it? This device is hiding it. {hiddenBy()}</p>
          </>
        )}
        {!test.isPending && (test.data === false || test.isError) && (
          <p>It didn't arrive. Turn notifications off and on again here, then send another test.</p>
        )}
      </div>
    </div>
  )
}

function ThisBrowser() {
  const { state, on, off, error, retry } = useThisBrowser()
  const failed = on.isError || off.isError

  return (
    <SectionPanel title={state === 'desktop' ? 'This app' : 'This browser'}>
      {state === 'ios' ? (
        <div className="space-y-2 text-sm">
          <p>On an iPhone or iPad, add Echo to your home screen first.</p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>In Safari, tap the Share button.</li>
            <li>Tap Add to Home Screen, then open Echo from there and come back to this page.</li>
          </ol>
        </div>
      ) : state === 'loading' ? (
        error ? (
          <div role="alert" className="space-y-2 text-sm">
            <p>{error.message}</p>
            <button type="button" className="btn btn-sm" onClick={() => retry()}>
              Try again
            </button>
          </div>
        ) : (
          <SkeletonRows rows={2} />
        )
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 text-sm">{SAYS[state]}</p>
          {state === 'off' && (
            <button
              type="button"
              className="btn btn-primary btn-sm pointer-coarse:min-h-11"
              disabled={on.isPending}
              onClick={() => on.mutate()}
            >
              {on.isPending ? 'Turning on…' : 'Turn on'}
            </button>
          )}
          {state === 'on' && (
            <button
              type="button"
              className="btn btn-outline btn-sm pointer-coarse:min-h-11"
              disabled={off.isPending}
              onClick={() => off.mutate()}
            >
              Turn off
            </button>
          )}
        </div>
      )}
      {state === 'on' && <TestThisBrowser />}
      {failed && (
        <p role="alert" className="mt-2 text-sm">
          That didn't work. Try again.
        </p>
      )}
    </SectionPanel>
  )
}

const browserZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

function QuietHoursForm({ saved }: { saved: QuietHours | null }) {
  const zone = browserZone()
  const [enabled, setEnabled] = useState(saved !== null)
  const [start, setStart] = useState(saved?.start ?? '22:00')
  const [end, setEnd] = useState(saved?.end ?? '07:00')
  const [issues, setIssues] = useState<{ path: PropertyKey[]; message: string }[]>()
  const save = useSaveNotificationSettings()

  const dirty = enabled
    ? !saved || saved.start !== start || saved.end !== end || saved.timeZone !== zone
    : saved !== null

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = updateNotificationSettingsSchema.safeParse({
      quietHours: enabled ? { start, end, timeZone: zone } : null,
    })
    if (!parsed.success) {
      // Every field is under `quietHours`, and `fieldErrorFor` reads an issue's first step.
      setIssues(parsed.error.issues.map(issue => ({ ...issue, path: issue.path.slice(1) })))
      return
    }
    setIssues(undefined)
    save.mutate(parsed.data)
  }

  const time = (id: 'start' | 'end', label: string, value: string, set: (v: string) => void) => (
    <div>
      <label htmlFor={`quiet-${id}`} className="label text-sm">
        {label}
      </label>
      <input
        id={`quiet-${id}`}
        type="time"
        className="input w-36 tabular-nums pointer-coarse:min-h-11"
        value={value}
        onChange={e => set(e.target.value)}
      />
      <FieldError message={fieldErrorFor(issues, id)} />
    </div>
  )

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11">
        <input
          type="checkbox"
          className="toggle toggle-primary toggle-sm"
          checked={enabled}
          onChange={e => setEnabled(e.target.checked)}
        />
        Use quiet hours
      </label>
      {enabled && (
        <>
          <div className="flex flex-wrap items-start gap-3">
            {time('start', 'From', start, setStart)}
            {time('end', 'Until', end, setEnd)}
          </div>
          <p className="text-sm text-muted">
            Every day, in this browser's time zone: {zone}.
            {saved && saved.timeZone !== zone && ` Saved now for ${saved.timeZone}.`}
          </p>
        </>
      )}
      <button
        type="submit"
        className="btn btn-primary btn-sm pointer-coarse:min-h-11"
        disabled={!dirty || save.isPending}
      >
        Save
      </button>
      {save.isSuccess && !dirty && (
        <span role="status" className="ml-3 text-sm text-muted">
          Saved
        </span>
      )}
    </form>
  )
}

function QuietHoursPanel() {
  const settings = useNotificationSettings()
  return (
    <SectionPanel
      title="Quiet hours"
      description="Nothing arrives on any device during them. It waits for you as unread."
    >
      {settings.data ? (
        <QuietHoursForm saved={settings.data.quietHours} />
      ) : settings.isError ? (
        <div role="alert" className="space-y-2 text-sm">
          <p>{settings.error.message}</p>
          <button type="button" className="btn btn-sm" onClick={() => settings.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <SkeletonRows rows={2} />
      )}
    </SectionPanel>
  )
}

export default function NotificationSettingsPage() {
  return (
    <div className="max-w-2xl space-y-4">
      <PageHeader
        title="Notifications"
        description="What reaches you when Echo is not on screen. For one channel, use the bell at its top."
      />
      <ThisBrowser />
      <QuietHoursPanel />
    </div>
  )
}
