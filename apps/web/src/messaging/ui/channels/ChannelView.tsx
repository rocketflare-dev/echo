import {
  ArrowRightStartOnRectangleIcon,
  CheckBadgeIcon,
  Cog6ToothIcon,
  TrashIcon,
  UsersIcon,
} from '@heroicons/react/24/outline'
import { ConfirmModal, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { ASK_ECHO_ID } from '@rocketflare/shared/ask-echo/index'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { useQueryClient } from '@tanstack/react-query'
import { Fragment, useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { DecisionList } from '../decisions/DecisionList'
import { AssistantLabel, EchoAvatar } from '../echo/EchoIdentity'
import { useClearEcho } from '../echo/useEcho'
import { GuestBadge } from '../guests/GuestBadge'
import { GuestsPresent } from '../guests/GuestsPresent'
import { useIsGuest } from '../guests/useIsGuest'
import { ConversationPane } from '../messages/ConversationPane'
import { dropUnlessOpensAt, loadAhead } from '../messages/hooks/useMessages'
import { openingAt } from '../messages/window'
import { NotifyMenu } from '../notifications/NotifyMenu'
import { OpenProfile, PersonButton } from '../people/PersonButton'
import { ProfileCard } from '../people/ProfileCard'
import { PresenceLine } from '../presence/Presence'
import { SidePanel } from '../SidePanel'
import { ChannelIcon } from './ChannelIcon'
import { ColumnHeader } from './ColumnHeader'
import { CreatedDetail } from './CreatedDetail'
import { useChannel, useChannelList, useJoinChannel, useLeaveChannel } from './hooks/useChannels'
import { useRememberConversation } from './lastConversation'
import { MembersModal } from './MembersModal'
import { NotThere } from './NotThere'
import { channelTitle, personName } from './names'

const HEADER_BUTTON = 'btn btn-ghost btn-sm gap-1 pointer-coarse:min-h-11 pointer-coarse:min-w-11'
/** In a narrow column the icon stands alone, and the word still names the button. */
const HEADER_WORD = 'sr-only @xl:not-sr-only'

function OpenChannel({ channel }: { channel: Channel }) {
  const navigate = useNavigate()
  const [showMembers, setShowMembers] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const join = useJoinChannel()
  const guest = useIsGuest()
  const leave = useLeaveChannel(() => navigate('/channels'))
  const title = channelTitle(channel)
  const [params, setParams] = useSearchParams()
  const thread = params.get('thread')
  const profile = params.get('profile')
  // The channel's decisions share the third column with a thread and a profile. A guest is not offered them.
  const decisions = !guest && params.has('decisions') && channel.kind !== 'dm'
  const beside = profile || thread || (decisions ? 'decisions' : null)
  // With a thread open, the linked message is one of its replies.
  const linked = Number(params.get('message') ?? Number.NaN)
  const target = Number.isInteger(linked) && linked > 0 ? linked : undefined

  const showThread = useCallback(
    (id: string | null) =>
      setParams(current => {
        const next = new URLSearchParams(current)
        next.delete('message')
        next.delete('profile')
        next.delete('decisions')
        if (id) next.set('thread', id)
        else next.delete('thread')
        return next
      }),
    [setParams]
  )
  const closePanel = useCallback(() => showThread(null), [showThread])
  const showDecisions = useCallback(
    (id = '') =>
      setParams(current => {
        const next = new URLSearchParams(current)
        for (const key of ['message', 'profile', 'thread']) next.delete(key)
        next.set('decisions', id)
        return next
      }),
    [setParams]
  )
  const backToThread = useCallback(() => showThread(thread), [showThread, thread])
  // Beside `thread` in the URL, which stays: closing the profile is going back to it.
  const openProfile = useCallback(
    (id: string) => {
      if (id === profile) return
      setParams(current => {
        const next = new URLSearchParams(current)
        next.delete('message')
        next.delete('decisions')
        next.set('profile', id)
        return next
      })
    },
    [setParams, profile]
  )
  useRememberConversation(channel)
  const { withEcho } = channel
  const [confirming, setConfirming] = useState(false)
  const [some, setSome] = useState(false)
  // Cleared, the conversation is drawn again from nothing.
  const [cleared, setCleared] = useState(0)
  const clear = useClearEcho(channel.id, () => {
    closePanel()
    setSome(false)
    setCleared(n => n + 1)
  })

  // The one other person of a direct message, whose name is its title.
  const only = channel.kind === 'dm' && channel.people.length === 1 ? channel.people[0] : undefined

  const guests = new Set(channel.guestIds)
  const labelled = guests.size > 0 && channel.kind !== 'dm' && !channel.community
  const guestPeople = channel.kind === 'dm' && channel.people.some(one => guests.has(one.id))

  const page = (
    <div className="@container flex min-h-0 flex-1">
      {/* Where both do not fit (700px, as in ui/index.css), the panel takes the area. */}
      <div
        className={`min-h-0 min-w-0 flex-1 flex-col ${beside ? 'hidden @min-[700px]:flex' : 'flex'}`}
      >
        <ColumnHeader
          actions={
            withEcho ? (
              some && (
                <button type="button" className={HEADER_BUTTON} onClick={() => setConfirming(true)}>
                  <TrashIcon aria-hidden="true" className="h-4 w-4" />
                  Clear
                </button>
              )
            ) : (
              <>
                {!guest && (
                  <button
                    type="button"
                    className={HEADER_BUTTON}
                    title="Members"
                    onClick={() => setShowMembers(true)}
                  >
                    <UsersIcon aria-hidden="true" className="h-4 w-4" />
                    <span className={HEADER_WORD}>Members</span>
                  </button>
                )}
                {!guest && channel.kind !== 'dm' && (
                  <button
                    type="button"
                    className={HEADER_BUTTON}
                    title="Decisions"
                    aria-expanded={decisions}
                    onClick={() => (decisions ? closePanel() : showDecisions())}
                  >
                    <CheckBadgeIcon aria-hidden="true" className="h-4 w-4" />
                    <span className={HEADER_WORD}>Decisions</span>
                  </button>
                )}
                {!guest && channel.kind !== 'dm' && (
                  <Link
                    to={`/channels/${channel.id}/settings`}
                    className={HEADER_BUTTON}
                    title="Settings"
                  >
                    <Cog6ToothIcon aria-hidden="true" className="h-4 w-4" />
                    <span className={HEADER_WORD}>Settings</span>
                  </Link>
                )}
                {channel.kind !== 'dm' && channel.isMember && (
                  <button
                    type="button"
                    className={HEADER_BUTTON}
                    title="Leave"
                    onClick={() => setLeaving(true)}
                  >
                    <ArrowRightStartOnRectangleIcon aria-hidden="true" className="h-4 w-4" />
                    <span className={HEADER_WORD}>Leave</span>
                  </button>
                )}
                {/* Last, so its menu, which opens leftwards, stays on a phone's screen. */}
                {channel.isMember && <NotifyMenu channel={channel} />}
              </>
            )
          }
        >
          {withEcho ? (
            <EchoAvatar />
          ) : (
            <ChannelIcon
              kind={channel.kind}
              pictureUrl={channel.pictureUrl}
              community={channel.community}
              large
            />
          )}
          <div className="min-w-0">
            {/* In a narrow column the label of guests goes below a name it would squeeze, in the place of who made it. */}
            <div
              className={`flex items-center gap-x-2 ${labelled ? 'flex-wrap gap-y-0.5 @xl:flex-nowrap' : ''}`}
            >
              <h1 className="min-w-0 max-w-full text-base font-semibold" title={title}>
                <PersonButton userId={only?.id} className="block max-w-full truncate">
                  {guestPeople && !only
                    ? channel.people.map((one, i) => (
                        <Fragment key={one.id}>
                          {i > 0 && ', '}
                          {personName(one)} {guests.has(one.id) && <GuestBadge />}
                        </Fragment>
                      ))
                    : title}
                </PersonButton>
              </h1>
              {only && guestPeople && <GuestBadge />}
              {labelled && (
                <GuestsPresent
                  count={guests.size}
                  onOpen={guest ? undefined : () => setShowMembers(true)}
                />
              )}
              {withEcho && <AssistantLabel />}
            </div>
            {channel.community ? (
              // Said to everyone who reads it: strangers do too.
              <p
                className="truncate text-muted text-xs"
                title="People outside the workspace read this channel"
              >
                Community
                <span className="sr-only @xl:not-sr-only">
                  {' '}
                  · people outside the workspace read this
                </span>
              </p>
            ) : (
              channel.kind !== 'dm' && (
                <div className={labelled ? 'hidden @xl:block' : undefined}>
                  <CreatedDetail channel={channel} />
                </div>
              )
            )}
            {only && <PresenceLine userId={only.id} className="text-xs" />}
            {/* Said to everyone who reads it, a guest too. */}
            {channel.kind === 'dm' && guests.size > 0 && (
              <p className="font-medium text-xs">Includes guests</p>
            )}
            {withEcho && (
              <p className="text-muted text-xs">
                Answers from the messages you can read. It can be wrong.
              </p>
            )}
          </div>
        </ColumnHeader>

        {clear.isError && (
          <p role="alert" className="shrink-0 px-3 py-2 text-error text-sm">
            Not cleared. {clear.error.message}
          </p>
        )}

        <div className="flex min-h-0 flex-1 flex-col">
          <ConversationPane
            key={`${channel.id}:${cleared}`}
            channel={channel}
            target={thread ? undefined : target}
            onReply={showThread}
            onContent={setSome}
            onShowDecisions={showDecisions}
          />
        </div>

        {!channel.isMember && channel.kind === 'public' && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-[color:var(--border-subtle)] px-3 py-3">
            <p className="text-sm text-muted">Join this channel to post in it.</p>
            <button
              type="button"
              className="btn btn-primary btn-sm pointer-coarse:min-h-11"
              disabled={join.isPending}
              onClick={() => join.mutate(channel.id)}
            >
              Join channel
            </button>
          </div>
        )}

        {withEcho && (
          <ConfirmModal
            isOpen={confirming}
            title={`Clear your conversation with ${ECHO_NAME}?`}
            message="Your questions and its answers are deleted for good."
            confirmText="Clear"
            confirmButtonClass="btn-error"
            isLoading={clear.isPending}
            onCancel={() => setConfirming(false)}
            onConfirm={() => clear.mutate(undefined, { onSettled: () => setConfirming(false) })}
          />
        )}
        {showMembers && <MembersModal channel={channel} onClose={() => setShowMembers(false)} />}
        <ConfirmModal
          isOpen={leaving}
          title={`Leave ${title}?`}
          message={
            guest && channel.community
              ? "You lose access at once. You can join again from the channel's page."
              : channel.kind === 'private' || guest
                ? 'You lose access at once, and need someone in it to add you back.'
                : 'You can still read it, and join again when you like.'
          }
          confirmText="Leave channel"
          isLoading={leave.isPending}
          onCancel={() => setLeaving(false)}
          onConfirm={() => leave.mutate(channel, { onSettled: () => setLeaving(false) })}
        />
      </div>
      {beside && (
        <SidePanel
          title={profile ? 'Profile' : thread ? 'Thread' : 'Decisions'}
          showing={beside}
          takesFocus={!thread || Boolean(profile)}
          onBack={profile && thread ? backToThread : undefined}
          onClose={closePanel}
        >
          {profile ? (
            <ProfileCard key={profile} userId={profile} />
          ) : thread ? (
            <ConversationPane
              key={thread}
              channel={channel}
              rootId={thread}
              target={target}
              onGone={withEcho ? closePanel : undefined}
              onShowDecisions={showDecisions}
            />
          ) : (
            <DecisionList
              key={params.get('decisions')}
              channel={channel}
              only={params.get('decisions') || undefined}
              onShowAll={showDecisions}
            />
          )}
        </SidePanel>
      )}
    </div>
  )
  return <OpenProfile value={openProfile}>{page}</OpenProfile>
}

/**
 * The conversation column for `/channels/:channelId`. Give it `key={channelId}`: what the server has
 * confirmed is per visit.
 */
export function ChannelView({ channelId }: { channelId: string }) {
  const channel = useChannel(channelId)
  const echoOn = useNavGuard()({ domain: ASK_ECHO_ID })
  const client = useQueryClient()
  // The list is kept up to date while other channels are open, so it knows best what is unread.
  const listed = useChannelList().data?.items.find(one => one.id === channelId)
  const answered = channel.isFetchedAfterMount
  const [confirmed, setConfirmed] = useState(false)
  if (!confirmed && answered && channel.isSuccess) setConfirmed(true)
  const held = confirmed ? channel.data : (listed ?? channel.data)

  // A private channel is not drawn until the server says it is still open to this person. Its
  // messages are asked for meanwhile, and the server checks that request the same way.
  // To a guest a community channel is as closed as a private one: they can be taken out of it.
  const guest = useIsGuest()
  const closable = held?.kind === 'private' || (guest && held?.kind === 'public')
  const waiting = held && closable && !confirmed ? held : undefined
  const [params] = useSearchParams()
  const direct = params.get('message') === null
  useEffect(() => {
    if (!waiting || !direct) return
    const at = openingAt(waiting)
    dropUnlessOpensAt(client, waiting.id, null, at)
    void loadAhead(client, waiting.id, at)
  }, [client, waiting, direct])

  // One plain state for a channel that is absent, never allowed or no longer allowed.
  if (channel.data === null || (held?.withEcho && !echoOn)) return <NotThere />

  if (held && !waiting) return <OpenChannel key={channelId} channel={held} />

  return (
    <>
      <ColumnHeader>
        <span className="sr-only">Conversation</span>
      </ColumnHeader>
      <div className="space-y-3 p-4">
        {channel.isError ? (
          <div role="alert" className="space-y-2 text-sm">
            <p>{channel.error.message}</p>
            <button type="button" className="btn btn-sm" onClick={() => channel.refetch()}>
              Try again
            </button>
          </div>
        ) : (
          <SkeletonRows />
        )}
      </div>
    </>
  )
}
