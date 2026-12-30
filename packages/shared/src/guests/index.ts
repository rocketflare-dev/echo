/**
 * Guests: people from outside the workspace, in the channels they were invited to and nowhere
 * else (docs/app/guests.md). Contracts. Served under `/api/messaging`:
 *
 *   GET    /channels/:id/guests                  invitations not answered yet → `guestInvitationsSchema`
 *   POST   /channels/:id/guests                  `inviteGuestSchema` → 201 `guestInvitedSchema`
 *   POST   /channels/:id/guests/:inviteId/resend → 204
 *   DELETE /channels/:id/guests/:inviteId        → 204: withdrawn for this channel
 *
 * Who may do what:
 * - Any member in a channel, public or private, invites to it, and sees who is waiting. Never a guest: 403
 *   `guests_cannot`. A member who only reads a public channel joins it first: 403 `not_in_channel`. A direct
 *   message takes none: 403 `guests_in_private_channels`
 * - Any member in a public channel takes a guest out of it. In a private one, whoever may remove people
 * - Who sent an invitation, and owners and admins in the channel, send it again or withdraw it
 * - An address that is a member's is 409 `already_member`; one invited as a member, 409 `already_invited`
 * - An address already a guest's is added at once. One waiting for another channel gets this one too, by
 *   the same email
 *
 * A guest reads only the conversations they are in, of public channels too, and knows only the people in them, without their email
 * addresses. They cannot create, browse or join a channel, add or remove people, or ask Echo. They may
 * write in a direct message only with people who share a channel with them, a community one aside: 403
 * `guest_not_shared`. Nothing is learned for the workspace from what a guest wrote.
 *
 * The role is the kit's kind that is shut out of every address it does not name (`APP_ROLES` in
 * `../units.ts`), so a route added later is closed to guests.
 */
import { z } from 'zod'

export const GUEST_ROLE = 'guest'
export const isGuestRole = (role: string | null | undefined): boolean => role === GUEST_ROLE

export const GUESTS_CANNOT = 'guests_cannot'
export const GUEST_NOT_SHARED = 'guest_not_shared'
/** A direct message takes no invitation. Its value is from when public channels took none either. */
export const GUESTS_IN_CHANNELS_ONLY = 'guests_in_private_channels'
/** Another app may not write for a person where a guest reads (docs/app/mcp.md). */
export const GUEST_READS = 'guest_reads'

/** Query-key root, and the entity nudged to a channel's members when its waiting invitations change. */
export const MESSAGING_GUESTS_ENTITY = 'messaging:guests'

export const inviteGuestSchema = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email('Enter an email address').max(254)),
})
export type InviteGuest = z.infer<typeof inviteGuestSchema>

export const guestInvitedSchema = z.object({
  /** `added`: they were a guest already, and are in the channel now. */
  outcome: z.enum(['invited', 'added']),
})
export type GuestInvited = z.infer<typeof guestInvitedSchema>

export const guestInvitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  invitedByName: z.string().nullable(),
  expiresAt: z.coerce.date(),
  /** The caller may send it again or withdraw it. */
  canManage: z.boolean(),
})
export type GuestInvitation = z.infer<typeof guestInvitationSchema>
export const guestInvitationsSchema = z.object({ items: z.array(guestInvitationSchema) })
export type GuestInvitations = z.infer<typeof guestInvitationsSchema>
