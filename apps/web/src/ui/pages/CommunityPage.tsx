/**
 * A community channel's page, `/community/<slug>` (`@rocketflare/shared/joining-page`): public and permanent,
 * where people from outside sign up and sign in again. It is the sign-in page's split frame with the channel on
 * it, and by where the reader stands it shows: the email form; "check your email"; the name to join under; why
 * they cannot join; or nothing at all, because someone already in goes straight to the channel.
 */
import {
  EnvelopeIcon,
  EnvelopeOpenIcon,
  ExclamationTriangleIcon,
  LockClosedIcon,
} from '@heroicons/react/24/outline'
import { magicLinkRequestSchema } from '@rocketflare/kit-contracts/identity/auth'
import { requestMagicLinkRoute } from '@rocketflare/kit-contracts/routes/session'
import { ApiError, api } from '@rocketflare/kit-ui/api/api-client'
import { AuthCard, SignedInAs } from '@rocketflare/kit-ui/components/identity/AuthCard'
import { useUiExtensions } from '@rocketflare/kit-ui/components/plugins/plugin-extensions'
import { FieldError, fieldErrorFor } from '@rocketflare/kit-ui/components/shared'
import { LoadingIndicator } from '@rocketflare/kit-ui/components/shell/LoadingIndicator'
import { useAppInfo } from '@rocketflare/kit-ui/hooks/useAppInfo'
import { useAuth } from '@rocketflare/kit-ui/hooks/useAuth'
import { useAuthMethods } from '@rocketflare/kit-ui/hooks/useAuthMethods'
import { signInLinkError } from '@rocketflare/kit-ui/hooks/useSignIn'
import { rememberCommunityPage, rememberLinkAsked } from '@rocketflare/kit-ui/navigation/navigation'
import {
  COMMUNITY_CLOSED,
  COMMUNITY_FULL,
  COMMUNITY_REMOVED,
} from '@rocketflare/shared/community/index'
import {
  type JoiningPage,
  type JoiningStanding,
  joinCommunitySchema,
  joiningPagePath,
  slugOfPath,
} from '@rocketflare/shared/joining-page/index'
import { useQueryClient } from '@tanstack/react-query'
import {
  type ComponentType,
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react'
import { Link, Navigate, useParams, useSearchParams } from 'react-router'
import { Turnstile, useTurnstile } from '@/ui/components/identity/Turnstile'
import { ChannelPicture } from '@/ui/components/joining/ChannelPicture'
import {
  joiningKeys,
  useJoinCommunity,
  useJoiningPage,
  useJoiningStanding,
} from './joining/useJoiningPage'

/** What an emailed link that failed says here (`/login?error=` brings it back). */
const LINK_ERRORS: Record<string, string> = {
  invalid_token: "That sign-in link isn't valid. Ask for a new one below.",
  expired: 'That sign-in link has expired or has already been used. Ask for a new one below.',
  not_invited: "That address can't sign in here at the moment.",
  blocked: 'This account has been blocked.',
}

export default function CommunityPage() {
  const { slug: written } = useParams()
  const slug = slugOfPath(`/community/${written}`)
  const { status, user, tenant, tenants, logout } = useAuth()
  const page = useJoiningPage(slug)
  const signedIn = status === 'authenticated'
  const standing = useJoiningStanding(
    slug ?? '',
    signedIn && page.data ? (tenant?.id ?? null) : null
  )
  const { name: appName } = useAppInfo()
  const channel = page.data?.name

  useEffect(() => {
    if (!channel) return
    const before = document.title
    document.title = `#${channel} · ${appName}`
    return () => {
      document.title = before
    }
  }, [channel, appName])

  const footer =
    signedIn && user && slug ? (
      <SignedInAs email={user.email} onSignOut={() => logout(joiningPagePath(slug))} />
    ) : null
  const frame = (children: ReactNode) => (
    <AuthCard split footer={footer}>
      {children}
    </AuthCard>
  )

  const missing = page.error instanceof ApiError && page.error.status === 404
  if (!slug || missing) return frame(<NoSuchPage />)
  if (page.isError) return frame(<Failed onRetry={() => void page.refetch()} />)
  if (!page.data || status === 'loading') return frame(<Skeleton />)

  const here = signedIn && tenant
  /** The channel is in another workspace than the one they are in. */
  const elsewhere = standing.error instanceof ApiError && standing.error.status === 404
  if (here && !elsewhere) {
    if (standing.isError) return frame(<Failed onRetry={() => void standing.refetch()} />)
    if (!standing.data) return frame(<Skeleton />)
    const at = standing.data
    if (at.standing === 'in') return <Enter slug={slug} channelId={at.channelId} />
    return frame(
      <>
        <Channel page={page.data} />
        {at.standing === 'may_join' ? (
          <JoinForm page={page.data} standing={at} onRefused={() => void standing.refetch()} />
        ) : (
          <Refused why={at.standing} name={page.data.name} />
        )}
      </>
    )
  }

  // Only the workspace's name is public, so theirs is found by it.
  const theirs = signedIn
    ? tenants.filter(t => t.id !== tenant?.id && t.name === page.data.workspaceName)
    : []
  return frame(
    <>
      <Channel page={page.data} />
      {theirs.length > 0 ? (
        <SwitchWorkspace workspaces={theirs} name={page.data.name} current={tenant?.name} />
      ) : (
        <SignIn page={page.data} />
      )}
    </>
  )
}

/** A guest's way back in is this page; then the channel, with nothing to press. */
function Enter({ slug, channelId }: { slug: string; channelId: string }) {
  const guest = useAuth().tenant?.role === 'guest'
  useEffect(() => {
    if (guest) rememberCommunityPage(joiningPagePath(slug))
  }, [guest, slug])
  return <Navigate to={`/channels/${channelId}`} replace />
}

/** The channel being joined: its picture, name, workspace, size and what it is for. */
function Channel({ page }: { page: JoiningPage }) {
  return (
    <header className="mb-7">
      <ChannelPicture url={page.pictureUrl} />
      <h1 className="mt-4 text-3xl font-semibold tracking-tight [overflow-wrap:anywhere]">
        #{page.name}
      </h1>
      <p className="mt-1 text-sm text-muted tabular-nums [overflow-wrap:anywhere]">
        in {page.workspaceName} · {page.people} {page.people === 1 ? 'person' : 'people'}
      </p>
      {page.about && (
        <p className="mt-3 whitespace-pre-wrap text-secondary [overflow-wrap:anywhere]">
          {page.about}
        </p>
      )}
    </header>
  )
}

/** The email form, the same for someone new and someone coming back. */
function SignIn({ page }: { page: JoiningPage }) {
  const [params, setParams] = useSearchParams()
  const methods = useAuthMethods()
  const turnstile = useTurnstile(methods.data?.turnstileSiteKey)
  const [email, setEmail] = useState('')
  const [fieldError, setFieldError] = useState<string>()
  const [submitError, setSubmitError] = useState<string>()
  const [sending, setSending] = useState(false)
  const [sentTo, setSentTo] = useState<string>()
  const code = params.get('error')
  const closed = page.state !== 'open'

  const send = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(undefined)
    const redirectTo = joiningPagePath(page.slug)
    const parsed = magicLinkRequestSchema.safeParse({
      email,
      redirectTo,
      turnstileToken: turnstile.token ?? undefined,
    })
    if (!parsed.success) {
      setFieldError(fieldErrorFor(parsed.error.issues, 'email') ?? 'Enter a valid email address')
      return
    }
    setFieldError(undefined)
    setSending(true)
    try {
      await api.post(requestMagicLinkRoute.path, parsed.data, { showErrorToast: false })
      rememberLinkAsked(redirectTo)
      if (code) setParams({}, { replace: true })
      setSentTo(parsed.data.email)
    } catch (error) {
      setSubmitError(signInLinkError(error))
    } finally {
      turnstile.spent()
      setSending(false)
    }
  }

  if (sentTo)
    return (
      <Sent email={sentTo} page={page} onAgain={() => setSentTo(undefined)}>
        <PolicyLinks />
      </Sent>
    )

  return (
    <>
      {code && (
        <div className="alert alert-error mb-4 text-sm" role="alert">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0" />
          <span>{LINK_ERRORS[code] ?? 'Sign in failed. Please try again.'}</span>
        </div>
      )}
      {closed && (
        <Note>
          {page.state === 'full'
            ? `#${page.name} is full.`
            : `#${page.name} isn't taking new people.`}{' '}
          If you're already in it, sign in here.
        </Note>
      )}
      {methods.isError ? (
        <Failed onRetry={() => void methods.refetch()} />
      ) : methods.data && !methods.data.magicLink ? (
        <Note>Signing in by email isn't available at the moment.</Note>
      ) : (
        <form onSubmit={send} className="space-y-3" noValidate>
          <div>
            <label htmlFor="community-email" className="label mb-1.5 text-sm">
              Email address
            </label>
            <label className="input flex w-full items-center gap-2 pointer-coarse:min-h-11">
              <EnvelopeIcon className="h-4 w-4 text-muted" />
              <input
                id="community-email"
                type="email"
                className="grow"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                readOnly={sending}
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? 'community-email-error' : undefined}
              />
            </label>
            <FieldError id="community-email-error" message={fieldError} />
          </div>
          <Turnstile check={turnstile} />
          {submitError && (
            <div className="alert alert-error text-sm" role="alert">
              <span>{submitError}</span>
            </div>
          )}
          <button
            type="submit"
            className="btn btn-primary w-full pointer-coarse:min-h-11"
            disabled={sending || !methods.data || !turnstile.ready}
          >
            {sending ? <LoadingIndicator size="sm" /> : turnstile.label('Email me a sign-in link')}
          </button>
        </form>
      )}
      <div className="mt-4 space-y-1 text-sm text-pretty text-muted">
        {!closed && <p>New or coming back, use this form. No password.</p>}
        <p>Once you're in, you can read it and write in it.</p>
      </div>
      <PolicyLinks />
    </>
  )
}

/** The same whatever the address is, so it claims no more than the server says. */
function Sent({
  email,
  page,
  onAgain,
  children,
}: {
  email: string
  page: JoiningPage
  onAgain: () => void
  children: ReactNode
}) {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => heading.current?.focus(), [])
  const address = <span className="font-medium text-base-content">{email}</span>
  return (
    <section className="border-t border-[color:var(--border-subtle)] pt-6">
      <EnvelopeOpenIcon aria-hidden="true" className="mb-3 h-8 w-8 text-primary" />
      <h2 ref={heading} tabIndex={-1} className="text-lg font-semibold outline-none">
        Check your email
      </h2>
      <p className="mt-1 text-secondary [overflow-wrap:anywhere]">
        {page.state === 'open' ? (
          <>We sent a sign-in link to {address}.</>
        ) : (
          <>
            If you're already in #{page.name}, a sign-in link is on its way to {address}.
          </>
        )}{' '}
        Open it on this device. It expires shortly.
      </p>
      <p className="mt-4 text-sm text-muted">
        Nothing arrived? Check spam, or{' '}
        <button type="button" className="link pointer-coarse:min-h-11" onClick={onAgain}>
          try again
        </button>
        .
      </p>
      {children}
    </section>
  )
}

/** Signed in and not yet in it: a new person says what to be called, anyone else just joins. */
function JoinForm({
  page,
  standing,
  onRefused,
}: {
  page: JoiningPage
  standing: JoiningStanding
  onRefused: () => void
}) {
  const { refresh, tenant } = useAuth()
  const client = useQueryClient()
  const join = useJoinCommunity(page.slug)
  const [name, setName] = useState('')
  const [fieldError, setFieldError] = useState<string>()
  const [joining, setJoining] = useState(false)
  const [submitError, setSubmitError] = useState<string>()
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(undefined)
    const parsed = joinCommunitySchema.safeParse(standing.askName ? { name } : {})
    if (!parsed.success || (standing.askName && !parsed.data.name)) {
      setFieldError('Enter a name')
      field.current?.focus()
      return
    }
    setFieldError(undefined)
    setJoining(true)
    try {
      await join.mutateAsync(parsed.data)
      // Their name is new, and so is what they can see.
      await refresh()
      void client.invalidateQueries({
        predicate: q => q.queryKey[0] !== 'auth' && q.queryKey[0] !== 'joining-page',
      })
      client.setQueryData(joiningKeys.standing(page.slug, tenant?.id ?? ''), {
        ...standing,
        standing: 'in',
      })
    } catch (error) {
      setJoining(false)
      const code = error instanceof ApiError ? error.code : undefined
      if (code === COMMUNITY_REMOVED || code === COMMUNITY_CLOSED || code === COMMUNITY_FULL)
        return onRefused()
      setSubmitError(error instanceof ApiError ? error.message : 'That did not work. Try again.')
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      {standing.askName && (
        <div>
          <label htmlFor="community-name" className="label mb-1.5 text-sm">
            What should people call you?
          </label>
          <input
            ref={field}
            id="community-name"
            className="input w-full pointer-coarse:min-h-11"
            autoComplete="name"
            maxLength={100}
            value={name}
            onChange={e => setName(e.target.value)}
            aria-invalid={fieldError ? true : undefined}
            aria-describedby={`community-name-hint${fieldError ? ' community-name-error' : ''}`}
          />
          <p id="community-name-hint" className="mt-1 text-xs text-muted">
            People in the channel see this name beside what you write.
          </p>
          <FieldError id="community-name-error" message={fieldError} />
        </div>
      )}
      {submitError && (
        <div className="alert alert-error text-sm" role="alert">
          <span>{submitError}</span>
        </div>
      )}
      <button
        type="submit"
        className="btn btn-primary h-auto min-h-10 w-full py-2 [overflow-wrap:anywhere] pointer-coarse:min-h-11"
        disabled={joining}
      >
        {joining ? <LoadingIndicator size="sm" /> : `Join #${page.name}`}
      </button>
    </form>
  )
}

function Refused({ why, name }: { why: 'removed' | 'closed' | 'full'; name: string }) {
  const words = {
    removed: `You were removed from #${name}, so you can't join it again. Someone in the channel can let you back in.`,
    closed: `#${name} isn't taking new people.`,
    full: `#${name} is full. You can try again later.`,
  }
  return (
    <>
      <Note>{words[why]}</Note>
      <Link to="/" className="btn btn-outline w-full pointer-coarse:min-h-11">
        Go to your channels
      </Link>
    </>
  )
}

function SwitchWorkspace({
  workspaces,
  name,
  current,
}: {
  workspaces: { id: string; name: string }[]
  name: string
  current: string | undefined
}) {
  const { selectTenant } = useAuth()
  const [busy, setBusy] = useState(false)
  return (
    <>
      <Note>
        #{name} is in another workspace
        {current ? ` than ${current}, the one you're in now` : ''}.
      </Note>
      <div className="space-y-2">
        {workspaces.map(workspace => (
          <button
            key={workspace.id}
            type="button"
            className="btn btn-primary w-full pointer-coarse:min-h-11"
            disabled={busy}
            onClick={() => {
              setBusy(true)
              selectTenant(workspace.id).catch(() => setBusy(false))
            }}
          >
            Switch to {workspace.name}
          </button>
        ))}
      </div>
    </>
  )
}

function Note({ children }: { children: ReactNode }) {
  return (
    <div className="surface-inset mb-4 flex gap-3 rounded-lg p-3 text-sm">
      <LockClosedIcon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted" />
      <p className="min-w-0 [overflow-wrap:anywhere]">{children}</p>
    </div>
  )
}

/** The links a unit puts under the sign-in options (extension `login.footer`): terms and privacy. */
function PolicyLinks() {
  const footers = useUiExtensions('login.footer') as ComponentType[]
  return footers.map(Footer => <Footer key={Footer.name} />)
}

function NoSuchPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight">There's no channel here</h1>
      <p className="mt-2 text-secondary">
        Check the address, or follow the link on the website that brought you.
      </p>
      <Link to="/login" className="btn btn-outline mt-6 w-full pointer-coarse:min-h-11">
        Go to sign in
      </Link>
    </>
  )
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="surface-inset rounded-lg p-4" role="alert">
      <p>This page didn't load. Check your connection and try again.</p>
      <button
        type="button"
        className="btn btn-primary btn-sm mt-3 pointer-coarse:min-h-11"
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  )
}

/** The page's own shape: picture, name, line, description, field and button. */
function Skeleton() {
  return (
    <div role="status" aria-label="Loading">
      <div className="skeleton h-24 w-24 rounded-2xl" />
      <div className="skeleton mt-4 h-8 w-48" />
      <div className="skeleton mt-2 h-4 w-40" />
      <div className="skeleton mt-4 h-4 w-full" />
      <div className="skeleton mt-2 h-4 w-3/4" />
      <div className="skeleton mt-8 h-10 w-full" />
      <div className="skeleton mt-3 h-10 w-full" />
    </div>
  )
}
