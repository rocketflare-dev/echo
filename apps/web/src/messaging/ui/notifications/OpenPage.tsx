/**
 * `/open/:tenantId?to=<path>`, where a notification leads (`openMessagePath`): switches to that
 * workspace when another is selected, then goes to the message.
 */
import { isSameOriginPath } from '@rocketflare/kit-contracts/identity/auth'
import { EmptyState, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

export default function OpenPage() {
  const { tenantId = '' } = useParams()
  const [params] = useSearchParams()
  const { tenant, tenants, selectTenant } = useAuth()
  const navigate = useNavigate()
  const [failed, setFailed] = useState<string>()
  const asked = useRef<string>(undefined)

  const to = params.get('to') ?? '/'
  const target = isSameOriginPath(to) ? to : '/'
  const there = tenant?.id === tenantId
  const member = there || tenants.some(t => t.id === tenantId)

  const change = useCallback(() => {
    setFailed(undefined)
    selectTenant(tenantId).catch(() => setFailed(tenantId))
  }, [selectTenant, tenantId])

  useEffect(() => {
    if (there) navigate(target, { replace: true })
    else if (member && asked.current !== tenantId) {
      asked.current = tenantId
      change()
    }
  }, [there, member, target, tenantId, navigate, change])

  const home = (
    <Link to="/" className="btn btn-sm pointer-coarse:min-h-11">
      Go to home
    </Link>
  )
  if (!member)
    return (
      <EmptyState
        message="You're not in that workspace"
        description="The message is somewhere you can't open."
        action={home}
      />
    )
  if (failed === tenantId)
    return (
      <EmptyState
        message="Couldn't open that workspace"
        action={
          <div className="flex gap-2">
            <button type="button" className="btn btn-primary btn-sm" onClick={change}>
              Try again
            </button>
            {home}
          </div>
        }
      />
    )
  return (
    <p role="status" className="p-6 text-center text-sm text-muted">
      Opening…
    </p>
  )
}
