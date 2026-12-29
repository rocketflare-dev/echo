/**
 * Mounted by `App.tsx` (extension `app.root`): covers the app until the person has agreed to the terms and,
 * apart, to their words being sent to the AI company. The server does not check it on sending, so a request
 * that fails covers nothing: nobody is locked out by a bad connection.
 */
import { ApiError, api, Modal, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { type Agree, type Agreement, agreementSchema } from '@rocketflare/shared/policies/index'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useLocation } from 'react-router'
import { agreementKey } from './keys'
import { useAgreement } from './usePolicies'

const URL = '/api/messaging/agreement'

/** Pages that belong to signing in, or to no workspace: nobody is asked there. */
const NOT_ASKED = [
  '/login',
  '/magic-link',
  '/invite',
  '/auth',
  '/native',
  '/cli',
  '/consent',
  '/select-tenant',
  '/pending',
  '/no-access',
  '/open',
  '/delete-account',
  // A community channel's page: asked once they are in the channel.
  '/community',
]

export function AgreementGate() {
  const { status, tenant, user } = useAuth()
  const { pathname } = useLocation()
  const asked = !NOT_ASKED.some(path => pathname === path || pathname.startsWith(`${path}/`))
  // `support` is a platform admin visiting: the workspace's agreement is not theirs to give.
  if (status !== 'authenticated' || !user || !tenant || tenant.role === 'support' || !asked)
    return null
  return <Asked key={`${user.id}:${tenant.id}`} tenantId={tenant.id} />
}

function Asked({ tenantId }: { tenantId: string }) {
  const { logout } = useAuth()
  const client = useQueryClient()
  const queryKey = agreementKey(tenantId)
  const { data, refetch } = useAgreement(tenantId)
  const [terms, setTerms] = useState(false)
  const [ai, setAi] = useState(false)

  const agree = useMutation({
    mutationFn: (body: Agree) =>
      api.put<Agreement>(URL, body, { schema: agreementSchema, showErrorToast: false }),
    onSuccess: next => client.setQueryData(queryKey, next),
    onError: async error => {
      if (!(error instanceof ApiError && error.code === 'agreement_changed')) return
      // What they ticked is not what is asked now.
      setTerms(false)
      setAi(false)
      await refetch()
    },
  })

  const id = useId()
  if (!data?.needed) return null
  const { termsUrl, privacyUrl } = data.policies
  const changed = agree.error instanceof ApiError && agree.error.code === 'agreement_changed'

  return (
    <Modal
      open
      onClose={() => {}}
      dismissable={false}
      closeButton={false}
      title={data.agreedBefore ? 'Our terms have changed' : 'Before you start'}
      description="Tick both boxes to use Echo in this workspace."
      initialFocus={`${id}-terms`}
      actions={
        <>
          <button
            type="button"
            className="btn btn-ghost pointer-coarse:min-h-11"
            onClick={() => void logout()}
          >
            Sign out
          </button>
          <button
            type="button"
            className="btn btn-primary pointer-coarse:min-h-11"
            disabled={!terms || !ai || agree.isPending}
            onClick={() =>
              agree.mutate({
                termsVersion: data.termsVersion,
                aiCompany: data.aiCompany,
                terms: true,
                ai: true,
              })
            }
          >
            {agree.isPending ? <span className="loading loading-spinner loading-sm" /> : 'Continue'}
          </button>
        </>
      }
    >
      <div className="space-y-4 text-base-content">
        {agree.isError && (
          <div className={`alert ${changed ? 'alert-info' : 'alert-error'} text-sm`} role="alert">
            <span>
              {changed
                ? 'What you are asked to agree to has changed. Read it and tick the boxes again.'
                : 'That did not work. Try again.'}
            </span>
          </div>
        )}
        <div className="flex gap-3">
          <input
            id={`${id}-terms`}
            type="checkbox"
            className="checkbox checkbox-primary mt-0.5 shrink-0"
            checked={terms}
            onChange={e => setTerms(e.target.checked)}
            aria-describedby={privacyUrl ? `${id}-privacy` : undefined}
          />
          <div>
            <label htmlFor={`${id}-terms`} className="block pointer-coarse:min-h-11">
              I agree to the{' '}
              {termsUrl ? (
                <PolicyLink href={termsUrl}>Terms of Service</PolicyLink>
              ) : (
                'Terms of Service'
              )}
            </label>
            {privacyUrl && (
              <p id={`${id}-privacy`} className="text-muted">
                How your data is handled is in the{' '}
                <PolicyLink href={privacyUrl}>privacy policy</PolicyLink>.
              </p>
            )}
          </div>
        </div>
        <div className="flex gap-3">
          <input
            id={`${id}-ai`}
            type="checkbox"
            className="checkbox checkbox-primary mt-0.5 shrink-0"
            checked={ai}
            onChange={e => setAi(e.target.checked)}
          />
          <label htmlFor={`${id}-ai`} className="pointer-coarse:min-h-11">
            I agree that my messages and documents are sent to {data.aiCompany}, which powers Echo's
            answers and search
          </label>
        </div>
      </div>
    </Modal>
  )
}

function PolicyLink({ href, children }: { href: string; children: string }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="link">
      {children}
    </a>
  )
}
