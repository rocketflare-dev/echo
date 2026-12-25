/**
 * Decide an access request. Approve = join an existing organisation (picker from
 * `/api/admin/tenants`, role) or create a new one owned by the requester — the latter hidden when
 * `tenancyMode === 'single'`. Reject = optional reason. Both post `decideAccessRequestSchema`.
 */
import {
  type AccessRequest,
  decideAccessRequestSchema,
} from '@rocketflare/kit-contracts/identity/access-requests'
import { slugify, type TenantRole } from '@rocketflare/kit-contracts/org/tenants'
import { useUiExtensions } from '@rocketflare/kit-ui/components/plugins/plugin-extensions'
import { FieldError, fieldErrorFor, Modal } from '@rocketflare/kit-ui/components/shared'
import {
  useApproveAccessRequest,
  useDecideAccessRequest,
} from '@rocketflare/kit-ui/hooks/useAdminAccessRequests'
import { useMemberAccess } from '@rocketflare/kit-ui/hooks/useMemberAccess'
import { useRoleLabel } from '@rocketflare/kit-ui/hooks/useRoleLabel'
import { useOrgWords } from '@rocketflare/kit-ui/kit-ui'
import { useEffect, useState } from 'react'

type Issues = { path: PropertyKey[]; message: string }[] | undefined

/**
 * The company domain of an address, or `null` for a public mailbox. Contributed by the unit that
 * ties domains to organisations: core may not import a domain, so it arrives as an extension.
 */
type CompanyDomainOf = (email: string) => string | null

/** `big-co.test` → `Big Co`: a first guess, which the approver can change. */
const workspaceNameFor = (domain: string) =>
  (domain.split('.')[0] ?? domain)
    .split('-')
    .filter(Boolean)
    .map(word => word[0]?.toUpperCase() + word.slice(1))
    .join(' ')

export function ApproveRequestModal({
  request,
  onClose,
}: {
  request: AccessRequest
  onClose: () => void
}) {
  const {
    decide,
    organisations,
    allowNewOrg,
    mode,
    setMode,
    effectiveTenantId,
    setTenantId,
    role,
    setRole,
    name,
    setName,
    submit,
    issues,
    approveIssue,
  } = useApproveAccessRequest(request, onClose)
  const roleLabel = useRoleLabel()
  const words = useOrgWords()
  const { offeredRoles } = useMemberAccess()
  const companyDomainOf = useUiExtensions('approval.company-domain')[0] as
    | CompanyDomainOf
    | undefined
  const domain = companyDomainOf?.(request.email) ?? null
  const mailbox = request.email.split('@').pop()?.toLowerCase()

  // The kit's hook already names it after the person, which is right for a public mailbox.
  useEffect(() => {
    if (domain) setName(workspaceNameFor(domain))
  }, [domain, setName])

  return (
    // ui-allow reflex-modal: an approval decided in place from the request list; the role and tenant picks are one decision, not a page of work
    <Modal
      open
      onClose={onClose}
      title={`Approve ${request.email}`}
      actions={
        <>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            disabled={decide.isPending}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="approve-form"
            className="btn btn-sm btn-primary"
            disabled={decide.isPending}
          >
            {decide.isPending ? <span className="loading loading-spinner loading-xs" /> : 'Approve'}
          </button>
        </>
      }
    >
      <form id="approve-form" onSubmit={submit} className="space-y-4" noValidate>
        {allowNewOrg && (
          <div role="tablist" className="tabs tabs-box tabs-sm w-fit">
            <button
              type="button"
              role="tab"
              className={`tab ${mode === 'join' ? 'tab-active' : ''}`}
              onClick={() => setMode('join')}
            >
              Join {words.anOrganisation}
            </button>
            <button
              type="button"
              role="tab"
              className={`tab ${mode === 'new_org' ? 'tab-active' : ''}`}
              onClick={() => setMode('new_org')}
            >
              New {words.organisation}
            </button>
          </div>
        )}

        {(mode === 'join' || companyDomainOf) && (
          <p className="text-sm text-secondary">
            {mode === 'join'
              ? 'Only this person joins.'
              : domain
                ? `Colleagues at ${domain} will join this workspace without waiting, unless another workspace already has ${domain}.`
                : `${mailbox} is a public mailbox, so colleagues will each need approval.`}
          </p>
        )}

        {mode === 'join' ? (
          <>
            <div>
              <label htmlFor="approve-tenant" className="label text-sm">
                {words.Organisation}
              </label>
              <select
                id="approve-tenant"
                className="select w-full"
                value={effectiveTenantId}
                onChange={e => setTenantId(e.target.value)}
              >
                {organisations.length === 0 && <option value="">No {words.organisations}</option>}
                {organisations.map(org => (
                  <option key={org.id} value={org.id}>
                    {org.name} (@{org.slug})
                  </option>
                ))}
              </select>
              <FieldError message={approveIssue('tenantId')} />
            </div>
            <div>
              <label htmlFor="approve-role" className="label text-sm">
                Role
              </label>
              <select
                id="approve-role"
                className="select w-full"
                value={role}
                onChange={e => setRole(e.target.value as TenantRole)}
              >
                {offeredRoles.map(r => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </select>
            </div>
          </>
        ) : (
          <div>
            <label htmlFor="approve-org-name" className="label text-sm">
              {words.Organisation} name
            </label>
            <input
              id="approve-org-name"
              className="input w-full"
              value={name}
              onChange={e => setName(e.target.value)}
            />
            <p className="text-xs text-muted mt-1">
              They become its owner. Slug: <code className="font-mono">{slugify(name)}</code>
            </p>
            <FieldError message={approveIssue('name') ?? approveIssue('slug')} />
          </div>
        )}
        <FieldError message={fieldErrorFor(issues, 'decision')} />
      </form>
    </Modal>
  )
}

export function RejectRequestModal({
  request,
  onClose,
}: {
  request: AccessRequest
  onClose: () => void
}) {
  const decide = useDecideAccessRequest()
  const [reason, setReason] = useState('')
  const [issues, setIssues] = useState<Issues>()

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    const parsed = decideAccessRequestSchema.safeParse({
      decision: 'reject',
      ...(reason.trim() ? { reason: reason.trim() } : {}),
    })
    if (!parsed.success) return setIssues(parsed.error.issues)
    setIssues(undefined)
    decide.mutate({ id: request.id, decision: parsed.data }, { onSuccess: onClose })
  }

  return (
    <Modal
      open
      onClose={onClose}
      title={`Reject ${request.email}`}
      actions={
        <>
          <button
            type="button"
            className="btn btn-sm"
            onClick={onClose}
            disabled={decide.isPending}
          >
            Cancel
          </button>
          <button
            type="submit"
            form="reject-form"
            className="btn btn-sm btn-error"
            disabled={decide.isPending}
          >
            {decide.isPending ? <span className="loading loading-spinner loading-xs" /> : 'Reject'}
          </button>
        </>
      }
    >
      <form id="reject-form" onSubmit={submit} noValidate>
        <label htmlFor="reject-reason" className="label text-sm">
          Reason <span className="text-muted">(optional, kept for the record)</span>
        </label>
        <textarea
          id="reject-reason"
          className="textarea w-full"
          rows={3}
          maxLength={1000}
          value={reason}
          onChange={e => setReason(e.target.value)}
        />
        <FieldError message={fieldErrorFor(issues, 'reason')} />
      </form>
    </Modal>
  )
}
