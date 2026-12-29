import {
  ChatBubbleLeftIcon,
  FaceSmileIcon,
  FlagIcon,
  PencilIcon,
} from '@heroicons/react/24/outline'
import { EmptyState, SkeletonRows, useAuth, useRoleLabel } from '@rocketflare/kit-sdk/ui-kit'
import { isGuestRole } from '@rocketflare/shared/guests/index'
import { useState } from 'react'
import { Link } from 'react-router'
import { BlockButton } from '../blocking/BlockButton'
import { avatarOf, personName } from '../channels/names'
import { StandingBadge } from '../guests/StandingBadge'
import { useIsGuest } from '../guests/useIsGuest'
import { useSharesPrivately } from '../guests/useSharesPrivately'
import { PresenceLine } from '../presence/Presence'
import { StatusModal } from '../presence/StatusModal'
import { useOwnPresence, usePersonPresence } from '../presence/usePresence'
import { ReportModal } from '../reports/ReportModal'
import { PersonAvatar } from './PersonAvatar'
import { useProfile } from './useProfile'

const ACTION = 'btn btn-sm gap-1 pointer-coarse:min-h-11'

/** Who someone is: the side panel's content. */
export function ProfileCard({ userId }: { userId: string }) {
  const { user } = useAuth()
  const roleLabel = useRoleLabel()
  const profile = useProfile(userId)
  const person = profile.data
  /** Whom the dialog is open for: another profile in this panel closes it. */
  const [reporting, setReporting] = useState<string | null>(null)
  const mine = useOwnPresence()
  const [saying, setSaying] = useState(false)
  const guest = useIsGuest()
  const shares = useSharesPrivately(userId, guest && userId !== user?.id)
  const presence = usePersonPresence(userId)

  if (person === null)
    return (
      <EmptyState
        message="No profile to show"
        description="They may have left this workspace, or the link may be wrong."
      />
    )
  // Never drawn from the cache: the server first says they are still here.
  if (!person || !profile.isFetchedAfterMount)
    return profile.isError ? (
      <div role="alert" className="space-y-2 p-4 text-sm">
        <p>The profile did not load.</p>
        <button type="button" className={ACTION} onClick={() => profile.refetch()}>
          Try again
        </button>
      </div>
    ) : (
      <SkeletonRows className="p-4" />
    )

  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
      <PersonAvatar person={avatarOf(person)} size="lg" />
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="min-w-0 break-words font-semibold text-xl">{personName(person)}</h3>
        {/* A colleague reads the role below. */}
        <StandingBadge of={isGuestRole(person.role) ? 'guest' : guest ? 'team' : undefined} />
      </div>
      {(!guest || shares || presence.active) && (
        <PresenceLine userId={person.id} className="text-sm" />
      )}
      {person.id === user?.id ? (
        <div className="flex flex-wrap gap-2">
          <Link to="/profile" className={ACTION}>
            <PencilIcon aria-hidden="true" className="size-4" />
            Edit profile
          </Link>
          {mine && (
            <button type="button" className={ACTION} onClick={() => setSaying(true)}>
              <FaceSmileIcon aria-hidden="true" className="size-4" />
              Set a status
            </button>
          )}
        </div>
      ) : (
        (!guest || shares) && (
          // Finds or starts the conversation: `../search/DirectMessageWith`.
          <Link to={`/channels?with=${person.id}`} className={ACTION}>
            <ChatBubbleLeftIcon aria-hidden="true" className="size-4" />
            Message
          </Link>
        )
      )}
      {/* A guest is told nobody's address or role. */}
      {!guest && (
        <dl className="space-y-3 text-sm">
          {person.email && (
            <div>
              <dt className="text-muted">Email</dt>
              <dd>
                <a
                  href={`mailto:${person.email}`}
                  className="break-all text-link underline-offset-2 hover:underline"
                >
                  {person.email}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt className="text-muted">Role</dt>
            <dd>{roleLabel(person.role)}</dd>
          </div>
        </dl>
      )}
      {person.id !== user?.id && (
        <div className="flex flex-wrap gap-2 border-[color:var(--border-subtle)] border-t pt-4">
          <button type="button" className={ACTION} onClick={() => setReporting(person.id)}>
            <FlagIcon aria-hidden="true" className="size-4" />
            Report
          </button>
          <BlockButton person={person} />
        </div>
      )}
      {saying && mine && <StatusModal mine={mine} onClose={() => setSaying(false)} />}
      {reporting === person.id && (
        <ReportModal
          subject={{ kind: 'person', userId: person.id, name: personName(person) }}
          onClose={() => setReporting(null)}
        />
      )}
    </div>
  )
}
