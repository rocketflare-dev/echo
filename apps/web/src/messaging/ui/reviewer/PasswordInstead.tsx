/**
 * After a sign-in link is asked for (extension `login.sent`): the password form when the address is the store
 * reviewer's, else the page's own "Check your email".
 */
import { LockClosedIcon } from '@heroicons/react/24/outline'
import { api, FieldError } from '@rocketflare/kit-sdk/ui-kit'
import { reviewerAnswerSchema, reviewerSignedInSchema } from '@rocketflare/shared/reviewer/index'
import { useMutation, useQuery } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'

const URL = '/api/hooks/messaging/reviewer'

export interface PasswordInsteadProps {
  email: string
  returnUrl: string
  onReset: () => void
  onSignedIn: (location: string) => void
  children: ReactNode
}

export function PasswordInstead({ email, children, ...rest }: PasswordInsteadProps) {
  const asked = useQuery({
    queryKey: ['messaging:reviewer', email],
    queryFn: () =>
      api.post(URL, { email }, { schema: reviewerAnswerSchema, showErrorToast: false }),
    retry: false,
  })
  if (asked.isPending)
    return (
      <div role="status" className="flex justify-center py-10">
        <span className="loading loading-spinner" />
        <span className="sr-only">One moment</span>
      </div>
    )
  return asked.data?.password ? <PasswordForm email={email} {...rest} /> : children
}

function PasswordForm({
  email,
  returnUrl,
  onReset,
  onSignedIn,
}: Omit<PasswordInsteadProps, 'children'>) {
  const [password, setPassword] = useState('')
  const signIn = useMutation({
    mutationFn: () =>
      api.post(
        `${URL}/sign-in`,
        { email, password, redirectTo: returnUrl },
        { schema: reviewerSignedInSchema, showErrorToast: false }
      ),
    onSuccess: ({ location }) => onSignedIn(location),
  })
  const busy = signIn.isPending || signIn.isSuccess
  return (
    <form
      className="space-y-3"
      onSubmit={event => {
        event.preventDefault()
        if (password) signIn.mutate()
      }}
    >
      <h1 className="text-2xl font-semibold tracking-tight">Enter your password</h1>
      <p className="text-secondary">
        For <span className="font-medium text-base-content">{email}</span>
      </p>
      {/* So a password manager knows whose it is. */}
      <input type="email" autoComplete="username" value={email} readOnly hidden />
      <div>
        <label htmlFor="reviewer-password" className="label text-sm">
          Password
        </label>
        <div className="input flex w-full items-center gap-2">
          <LockClosedIcon className="h-4 w-4 text-muted" />
          <input
            id="reviewer-password"
            type="password"
            className="grow"
            autoComplete="current-password"
            // biome-ignore lint/a11y/noAutofocus: the one field of a form the person just asked for
            autoFocus
            value={password}
            onChange={event => setPassword(event.target.value)}
            disabled={busy}
            aria-invalid={signIn.isError || undefined}
            aria-describedby={signIn.isError ? 'reviewer-password-error' : undefined}
          />
        </div>
        <FieldError id="reviewer-password-error" message={signIn.error?.message} />
      </div>
      <button type="submit" className="btn btn-primary w-full" disabled={busy || !password}>
        {busy ? <span className="loading loading-spinner loading-sm" /> : 'Sign in'}
      </button>
      <p className="text-center text-xs text-muted">
        <button type="button" className="link link-hover" onClick={onReset} disabled={busy}>
          Use another address
        </button>
      </p>
    </form>
  )
}
