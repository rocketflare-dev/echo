/** In a channel's members: inviting someone from outside, and who has not answered yet. */
import { FieldError, formatDate, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { type GuestInvitation, inviteGuestSchema } from '@rocketflare/shared/guests/index'
import { type FormEvent, useId, useState } from 'react'
import {
  refusalWords,
  useGuestInvitations,
  useInviteGuest,
  useResendInvitation,
  useWithdrawInvitation,
} from './useGuestInvitations'

const BUTTON = 'btn btn-sm pointer-coarse:min-h-11'
const SMALL = 'btn btn-ghost btn-xs pointer-coarse:min-h-11'

function InviteForm({
  channelId,
  open,
  onDone,
}: {
  channelId: string
  open: boolean
  onDone: () => void
}) {
  const invite = useInviteGuest(channelId)
  const [email, setEmail] = useState('')
  const [problem, setProblem] = useState<string>()
  const [sent, setSent] = useState<string>()
  const warning = useId()
  const error = useId()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setSent(undefined)
    invite.reset()
    const parsed = inviteGuestSchema.safeParse({ email })
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message)
      return
    }
    setProblem(undefined)
    const address = parsed.data.email
    invite.mutate(address, {
      onSuccess: ({ outcome }) => {
        setEmail('')
        setSent(
          outcome === 'added'
            ? `${address} is in the channel now.`
            : `An email is on its way to ${address}.`
        )
      },
    })
  }

  return (
    <form className="space-y-3" onSubmit={submit} noValidate>
      <label className="block text-sm font-medium">
        Their email address
        <input
          type="email"
          className="input input-bordered input-sm mt-1 block w-full pointer-coarse:min-h-11"
          value={email}
          autoComplete="off"
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${warning} ${error}` : warning}
          onChange={e => setEmail(e.target.value)}
        />
      </label>
      <FieldError id={error} message={problem} />
      <div id={warning} className="alert alert-warning block space-y-1 text-sm">
        <p>
          They will be able to read everything already said in this channel, files included, and
          everything said from now on.
        </p>
        {open && (
          <p>
            That includes what Echo has answered here, which may draw on other channels. While a
            guest is here, Echo answers from this channel alone.
          </p>
        )}
      </div>
      <div className="flex gap-2">
        <button
          type="submit"
          className={`${BUTTON} btn-primary`}
          disabled={!email.trim() || invite.isPending}
        >
          {invite.isPending ? 'Sending…' : 'Send invitation'}
        </button>
        <button type="button" className={BUTTON} onClick={onDone}>
          Close
        </button>
      </div>
      <p role="status" className="text-sm empty:hidden">
        {sent}
      </p>
      {invite.isError && (
        <p role="alert" className="text-error text-sm">
          {refusalWords(invite.error)}
        </p>
      )}
    </form>
  )
}

function Waiting({ channelId, one }: { channelId: string; one: GuestInvitation }) {
  const resend = useResendInvitation(channelId)
  const withdraw = useWithdrawInvitation(channelId)
  const failed = resend.error ?? withdraw.error
  return (
    <li className="space-y-1 py-2 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="break-all">{one.email}</p>
          <p className="text-muted text-xs">
            {one.invitedByName && `Invited by ${one.invitedByName}. `}Expires{' '}
            {formatDate(one.expiresAt)}
          </p>
        </div>
        {one.canManage && (
          <div className="flex gap-1">
            <button
              type="button"
              className={SMALL}
              aria-label={`Send again to ${one.email}`}
              disabled={resend.isPending}
              onClick={() => resend.mutate(one.id)}
            >
              Send again
            </button>
            <button
              type="button"
              className={SMALL}
              aria-label={`Withdraw the invitation to ${one.email}`}
              disabled={withdraw.isPending}
              onClick={() => withdraw.mutate(one.id)}
            >
              Withdraw
            </button>
          </div>
        )}
      </div>
      <p role="status" className="text-muted text-xs empty:hidden">
        {resend.isSuccess && 'Sent again.'}
      </p>
      {failed && (
        <p role="alert" className="text-error text-xs">
          {refusalWords(failed)}
        </p>
      )}
    </li>
  )
}

/** `open`: a public channel, where people wrote expecting colleagues alone, and Echo answered from others. */
export function GuestInvites({ channelId, open }: { channelId: string; open: boolean }) {
  const [inviting, setInviting] = useState(false)
  const waiting = useGuestInvitations(channelId)
  const items = waiting.data?.items ?? []
  return (
    <section
      aria-label="People from outside"
      className="space-y-3 border-[color:var(--border-subtle)] border-t pt-3"
    >
      {inviting ? (
        <InviteForm channelId={channelId} open={open} onDone={() => setInviting(false)} />
      ) : (
        <button type="button" className={BUTTON} onClick={() => setInviting(true)}>
          Invite someone from outside
        </button>
      )}
      {waiting.isPending ? (
        <SkeletonRows rows={1} />
      ) : waiting.isError ? (
        <p role="alert" className="text-sm">
          The waiting invitations did not load.
        </p>
      ) : (
        items.length > 0 && (
          <div>
            <h3 className="text-sm font-medium">Waiting for an answer</h3>
            <ul
              aria-label="Waiting invitations"
              className="divide-y divide-[color:var(--border-subtle)]"
            >
              {items.map(one => (
                <Waiting key={one.id} channelId={channelId} one={one} />
              ))}
            </ul>
          </div>
        )
      )}
    </section>
  )
}
