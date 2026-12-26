/**
 * Settings → People: members (role select, remove) and pending invitations (resend, revoke),
 * plus the invite modal (one address, or a bulk paste). Who may do what:
 * `useMemberAccess()` (the rules: `lib/member-access.ts`): `manage TenantMember` changes roles,
 * removes and invites; owner rows and the owner role need an owner or a global admin; `support`
 * and IdP-managed rows are read-only.
 * Invitation "copy link" appears only when the server includes a `token` on the row.
 * Groups come back on the member row itself — one query for the page, never one per group —
 * and "Edit groups" opens `MemberGroupsModal` for `manage Group`.
 */

import {
  CheckIcon,
  ClipboardIcon,
  EnvelopeIcon,
  PaperAirplaneIcon,
  TrashIcon,
  UserGroupIcon,
  UserPlusIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline'
import type { Member, TenantRole } from '@rocketflare/kit-contracts/org/tenants'
import type { TenantMemberField } from '@rocketflare/kit-contracts/registry/subjects'
import { RoleBadge } from '@rocketflare/kit-ui/components/permissions/RoleBadge'
import {
  Avatar,
  ConfirmModal,
  EmptyState,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
} from '@rocketflare/kit-ui/components/shared'
import { formatDate, timeAgo } from '@rocketflare/kit-ui/display/format'
import { useAuth } from '@rocketflare/kit-ui/hooks/useAuth'
import { useFlash } from '@rocketflare/kit-ui/hooks/useFlash'
import {
  useInvitations,
  useResendInvitation,
  useRevokeInvitation,
} from '@rocketflare/kit-ui/hooks/useInvitations'
import { useMemberAccess } from '@rocketflare/kit-ui/hooks/useMemberAccess'
import {
  useMembers,
  useRemoveMember,
  useUpdateMemberRole,
} from '@rocketflare/kit-ui/hooks/useMembers'
import { usePermissions } from '@rocketflare/kit-ui/hooks/usePermissions'
import { useRoleLabel } from '@rocketflare/kit-ui/hooks/useRoleLabel'
import { useOrgWords } from '@rocketflare/kit-ui/kit-ui'
import { personColour } from '@rocketflare/shared/profiles/colour'
import { useState } from 'react'
import { InviteModal } from './InviteModal'
import { MemberGroupsModal } from './MemberGroupsModal'

/** A row action: an icon, named for the person it acts on. A full fingertip on a touch screen. */
const ACTION =
  'btn btn-ghost btn-sm btn-square text-muted pointer-coarse:min-h-11 pointer-coarse:min-w-11'
/** The same with room for a word beside the icon, for what just worked. */
const ACTION_DONE = 'btn btn-ghost btn-sm gap-1 text-muted pointer-coarse:min-h-11'

export default function People() {
  const [inviteOpen, setInviteOpen] = useState(false)
  const { can } = usePermissions()
  const canManage = can('manage', 'TenantMember')

  return (
    <div className="space-y-4">
      <MembersPanel onInvite={canManage ? () => setInviteOpen(true) : undefined} />
      <InvitationsPanel />
      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} />
    </div>
  )
}

function MembersPanel({ onInvite }: { onInvite?: () => void }) {
  const { user, tenant } = useAuth()
  const [page, setPage] = useState(1)
  const { data, isLoading, isFetching } = useMembers({ page })
  const updateRole = useUpdateMemberRole()
  const removeMember = useRemoveMember()
  const roleLabel = useRoleLabel()
  const words = useOrgWords()
  const [removing, setRemoving] = useState<Member | null>(null)
  const [editingGroups, setEditingGroups] = useState<Member | null>(null)

  // The Groups column shows for everyone (a badge is not a secret); editing is `manage Group`.
  const {
    canManageMembers: canManage,
    canManageGroups,
    assignableRoles,
    roleLocked,
    canRemove,
    isExternal,
  } = useMemberAccess()
  const members = data?.items ?? []
  // The roster fields this role reads (the matrix's field rule; every field by default): a
  // withheld field is absent from every row, so its column is not drawn at all.
  const { ability } = usePermissions()
  const reads = (field: TenantMemberField) => ability.can('read', 'TenantMember', field)
  const show = {
    email: reads('email'),
    // Only when somebody on this page has one: a column of dashes says nothing.
    groups: reads('groups') && members.some(m => m.groups?.length),
    joinedAt: reads('joinedAt'),
    lastLoginAt: reads('lastLoginAt'),
  }

  return (
    <SectionPanel
      flush
      title="Members"
      description={
        data
          ? `${data.pagination.total} ${data.pagination.total === 1 ? 'person' : 'people'}`
          : undefined
      }
      actions={
        onInvite && (
          <button type="button" className="btn btn-primary btn-sm gap-1.5" onClick={onInvite}>
            <UserPlusIcon className="w-4 h-4" />
            Invite
          </button>
        )
      }
    >
      {isLoading ? (
        <div className="px-5 pb-5">
          <SkeletonRows rows={4} />
        </div>
      ) : members.length === 0 ? (
        <EmptyState icon={UserGroupIcon} message="No members yet" />
      ) : (
        <div className="@container overflow-x-auto">
          <table className="data-table people-table">
            <thead>
              <tr>
                <th>Person</th>
                <th>Role</th>
                {show.groups && <th>Groups</th>}
                {show.joinedAt && <th className="people-joined">Joined</th>}
                {show.lastLoginAt && <th>Last sign-in</th>}
                {canManage && <th className="text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {members.map(m => (
                <tr key={m.userId}>
                  <td className="people-who">
                    <div className="flex items-center gap-3">
                      {/* The person's own colour, as in every conversation. */}
                      <span
                        className="person-avatar inline-flex shrink-0"
                        data-colour={personColour(m.userId)}
                      >
                        <Avatar person={{ id: m.userId, name: m.name, avatarUrl: m.avatarUrl }} />
                      </span>
                      <div className="min-w-0 break-words">
                        <div className="font-medium">
                          {m.name}
                          {m.userId === user?.id && (
                            <span className="ml-2 text-xs text-muted">(you)</span>
                          )}
                        </div>
                        {show.email && <div className="text-xs text-secondary">{m.email}</div>}
                      </div>
                    </div>
                  </td>
                  <td>
                    {roleLocked(m) ? (
                      <span className="inline-flex items-center gap-1.5">
                        <RoleBadge role={m.role} />
                        {m.source === 'idp' && (
                          <span
                            className="badge badge-sm badge-ghost"
                            title="Managed outside this app: change it where it is managed"
                          >
                            Managed
                          </span>
                        )}
                      </span>
                    ) : (
                      <select
                        className="select select-sm w-auto"
                        aria-label={`Role for ${m.name}`}
                        value={m.role}
                        disabled={updateRole.isPending}
                        onChange={e =>
                          updateRole.mutate({
                            userId: m.userId,
                            role: e.target.value as TenantRole,
                          })
                        }
                      >
                        {/* A role the app no longer declares: shown, never offered, so it is repaired. */}
                        {!(assignableRoles as string[]).includes(m.role) && (
                          <option value={m.role} disabled>
                            {roleLabel(m.role)}
                          </option>
                        )}
                        {assignableRoles.map(r => (
                          <option key={r} value={r}>
                            {roleLabel(r)}
                          </option>
                        ))}
                      </select>
                    )}
                  </td>
                  {show.groups && (
                    <td>
                      {!!m.groups?.length && (
                        <span className="flex flex-wrap gap-1">
                          {m.groups.map(group => (
                            <span
                              key={group.id}
                              className="badge badge-sm badge-ghost"
                              title={`${group.typeName}: ${group.name}`}
                            >
                              {group.name}
                            </span>
                          ))}
                        </span>
                      )}
                    </td>
                  )}
                  {show.joinedAt && (
                    <td
                      className="people-joined text-secondary whitespace-nowrap"
                      data-label="Joined"
                    >
                      {formatDate(m.joinedAt)}
                    </td>
                  )}
                  {show.lastLoginAt && (
                    <td className="text-secondary whitespace-nowrap" data-label="Last sign-in">
                      {timeAgo(m.lastLoginAt)}
                    </td>
                  )}
                  {canManage && (
                    <td className="people-actions text-right whitespace-nowrap">
                      {canManageGroups && !isExternal(m) && (
                        <button
                          type="button"
                          className={ACTION}
                          aria-label={`Edit groups for ${m.name}`}
                          title="Edit groups"
                          onClick={() => setEditingGroups(m)}
                        >
                          <UserGroupIcon className="w-4 h-4" />
                        </button>
                      )}
                      {canRemove(m) && (
                        <button
                          type="button"
                          className={`${ACTION} hover:text-error`}
                          aria-label={`Remove ${m.name}`}
                          title="Remove"
                          onClick={() => setRemoving(m)}
                        >
                          <TrashIcon className="w-4 h-4" />
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <div className="px-5 pb-5">
          <PaginationControls
            pagination={data.pagination}
            onPageChange={setPage}
            isLoading={isFetching}
          />
        </div>
      )}
      <MemberGroupsModal member={editingGroups} onClose={() => setEditingGroups(null)} />
      <ConfirmModal
        isOpen={removing !== null}
        title="Remove member"
        message={`Remove ${removing?.name ?? ''} from ${tenant?.name ?? `this ${words.organisation}`}? They lose access immediately.`}
        confirmText="Remove"
        confirmButtonClass="btn-error"
        isLoading={removeMember.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) removeMember.mutate(removing.userId, { onSuccess: () => setRemoving(null) })
        }}
      />
    </SectionPanel>
  )
}

function InvitationsPanel() {
  const { can } = usePermissions()
  const [page, setPage] = useState(1)
  const { data, isLoading, isFetching } = useInvitations({ page })
  const resend = useResendInvitation()
  const revoke = useRevokeInvitation()
  const canManage = can('manage', 'Invitation')
  const items = (data?.items ?? []).filter(i => i.status === 'pending')
  // What just worked shows on the button for two seconds: toasts are for errors only
  const [done, setDone] = useFlash<{ id: string; action: 'copied' | 'resent' }>()

  const copyLink = async (id: string, token: string) => {
    await navigator.clipboard.writeText(
      `${window.location.origin}/invite/${encodeURIComponent(token)}`
    )
    setDone({ id, action: 'copied' })
  }

  return (
    <SectionPanel flush title="Pending invitations">
      {isLoading ? (
        <div className="px-5 pb-5">
          <SkeletonRows rows={2} />
        </div>
      ) : items.length === 0 ? (
        <EmptyState icon={EnvelopeIcon} message="No pending invitations" size="sm" />
      ) : (
        <div className="@container overflow-x-auto">
          <table className="data-table people-table">
            <thead>
              <tr>
                <th>Email</th>
                <th>Role</th>
                <th>Invited by</th>
                <th>Expires</th>
                {canManage && <th className="text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {items.map(invite => {
                const token =
                  'token' in invite && typeof invite.token === 'string' ? invite.token : null
                const copied = done?.id === invite.id && done.action === 'copied'
                const resent = done?.id === invite.id && done.action === 'resent'
                return (
                  <tr key={invite.id}>
                    <td className="people-who">
                      <div className="flex items-center gap-3">
                        {/* Not a person yet: an envelope where their picture will be. */}
                        <span className="grid h-9 w-9 shrink-0 place-items-center surface-inset rounded-full">
                          <EnvelopeIcon className="w-4 h-4 text-muted" aria-hidden="true" />
                        </span>
                        <span className="min-w-0 break-all font-medium">{invite.email}</span>
                      </div>
                    </td>
                    <td>
                      <RoleBadge role={invite.role} />
                    </td>
                    <td className="text-secondary" data-label="Invited by">
                      {invite.invitedByName ?? '—'}
                    </td>
                    <td className="text-secondary whitespace-nowrap" data-label="Expires">
                      {formatDate(invite.expiresAt)}
                    </td>
                    {canManage && (
                      <td className="people-actions text-right whitespace-nowrap">
                        {token && (
                          <button
                            type="button"
                            className={copied ? ACTION_DONE : ACTION}
                            aria-label={`${copied ? 'Copied' : 'Copy'} link for ${invite.email}`}
                            title="Copy link"
                            onClick={() => copyLink(invite.id, token)}
                          >
                            {copied ? (
                              <>
                                <CheckIcon className="w-4 h-4" />
                                Copied
                              </>
                            ) : (
                              <ClipboardIcon className="w-4 h-4" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          className={resent ? ACTION_DONE : ACTION}
                          aria-label={
                            resent ? `Sent again to ${invite.email}` : `Resend to ${invite.email}`
                          }
                          title="Resend"
                          disabled={resend.isPending}
                          onClick={() =>
                            resend.mutate(invite.id, {
                              onSuccess: () => setDone({ id: invite.id, action: 'resent' }),
                            })
                          }
                        >
                          {resent ? (
                            <>
                              <CheckIcon className="w-4 h-4" />
                              Sent
                            </>
                          ) : (
                            <PaperAirplaneIcon className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          type="button"
                          className={`${ACTION} hover:text-error`}
                          aria-label={`Revoke the invitation for ${invite.email}`}
                          title="Revoke"
                          disabled={revoke.isPending}
                          onClick={() => revoke.mutate(invite.id)}
                        >
                          <XMarkIcon className="w-4 h-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      {data && (
        <div className="px-5 pb-5">
          <PaginationControls
            pagination={data.pagination}
            onPageChange={setPage}
            isLoading={isFetching}
          />
        </div>
      )}
    </SectionPanel>
  )
}
