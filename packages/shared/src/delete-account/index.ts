/**
 * A person deleting their own account, with every workspace it is in.
 *
 *   GET     /api/me/deletion   → `accountDeletionSchema`: what would happen
 *   DELETE  /api/me            `deleteAccountSchema` → 202, signed out everywhere
 *
 * A platform admin does the same for somebody who asked by email:
 *
 *   GET     /api/admin/users/:id/deletion   → `accountDeletionSchema`
 *   DELETE  /api/admin/users/:id            `adminDeleteAccountSchema` → 202
 *
 * - The admin types the person's address: 400 `email_mismatch` for another. A blocked person's account may go
 *   too; 409 `account_deleting` for one already going
 * - 409 `hand_over_first` while a workspace with other people in it has no other owner, 403 `platform_admin`
 *   for a platform admin, 403 `session_required` for an API key
 * - It cannot be undone. Nobody can sign in as them from that moment, and a job does the rest
 * - Their name, address, photo, settings, connections, devices and own conversation with Echo go. What they said to
 *   others stays, with no name, unless they ask for it to go too: `deleteMessages`
 * - A workspace they are alone in is deleted with everything in it
 */
import { z } from 'zod'

/** What the person types. */
export const DELETE_ACCOUNT_WORD = 'DELETE'

const workspaces = z.array(z.object({ id: z.uuid(), name: z.string() }))

export const accountDeletionSchema = z.object({
  /** `null`: they may. */
  refused: z.enum(['platform_admin', 'hand_over_first']).nullable(),
  /** Needing another owner first. */
  handOver: workspaces,
  /** Deleted with the account. */
  alone: workspaces,
  /** They leave these. */
  leaves: workspaces,
})
export type AccountDeletion = z.infer<typeof accountDeletionSchema>

export const deleteAccountSchema = z.object({
  confirm: z.literal(DELETE_ACCOUNT_WORD),
  deleteMessages: z.boolean().default(false),
})
export type DeleteAccount = z.input<typeof deleteAccountSchema>

export const adminDeleteAccountSchema = z.object({
  /** The address of the account, as a check that it is the right one. */
  email: z.string().trim().min(1).max(320),
  deleteMessages: z.boolean().default(false),
})
export type AdminDeleteAccount = z.input<typeof adminDeleteAccountSchema>

/** `blockedSource` of an account on its way out starts with this. */
export const ACCOUNT_DELETION_SOURCE = 'account_deletion'

/** Finish deleting one account. Safe to run twice. */
export const DELETE_ACCOUNT_JOB = 'messaging.delete-account'
export const deleteAccountPayloadSchema = z.object({
  userId: z.uuid(),
  deleteMessages: z.boolean(),
})
export type DeleteAccountPayload = z.infer<typeof deleteAccountPayloadSchema>
