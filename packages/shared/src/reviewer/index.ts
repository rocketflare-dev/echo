/**
 * The one account that signs in with a password: an app store's reviewer, who has no mailbox of ours to open
 * a link in. Off, with no trace, unless the server has both secrets. Signed out, under `/api/hooks/messaging`:
 *
 *   POST  /reviewer           `reviewerAskSchema` → `reviewerAnswerSchema`: whether this address signs in with the password
 *   POST  /reviewer/sign-in   `reviewerSignInSchema` → `reviewerSignedInSchema` and the session cookie;
 *                             401 `wrong_password`, for an address that is not the reviewer's too;
 *                             409 `account_being_deleted`; 403 `reviewer_refused`
 *
 * - The sign-in page asks after a link is requested, and shows the password in place of "Check your email". No
 *   link is ever sent to that address
 * - It opens the demo workspace, as a member, and nothing else: an account that belongs anywhere else, or runs
 *   the server, is refused
 * - The demo workspace, its people and what they said are made at the sign-in, so a deleted account comes back
 * - Each sign-in forgets what the account agreed to, so every reviewer is asked
 */
import { z } from 'zod'

/** A shorter password leaves this off: it never expires, so it must not be one that can be guessed. */
export const REVIEWER_PASSWORD_MIN = 16

const blankAsUnset = <T extends z.ZodType>(schema: T) =>
  z.preprocess(value => (value === '' ? undefined : value), schema.optional())

export const reviewerConfigShape = {
  /** Both are secrets. The address needs no mailbox. */
  REVIEWER_EMAIL: blankAsUnset(z.string().trim().toLowerCase().pipe(z.email())),
  REVIEWER_PASSWORD: blankAsUnset(z.string()),
}

const email = z.string().trim().toLowerCase().pipe(z.email().max(320))

export const reviewerAskSchema = z.object({ email })
export type ReviewerAsk = z.infer<typeof reviewerAskSchema>
export const reviewerAnswerSchema = z.object({ password: z.boolean() })

export const reviewerSignInSchema = z.object({
  email,
  password: z.string().min(1).max(200),
  /** Where to land: a path of this app's. */
  redirectTo: z.string().max(2048).optional(),
})
export type ReviewerSignIn = z.infer<typeof reviewerSignInSchema>
export const reviewerSignedInSchema = z.object({ location: z.string() })
