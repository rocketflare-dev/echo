/** `/api/hooks/messaging`, signed out: the paths in `@rocketflare/shared/reviewer/index`. */
import { asDatabaseOwner } from '@rocketflare/kit-sdk/db'
import { ApiError } from '@rocketflare/kit-sdk/errors'
import { createRouter, rateLimit, validate } from '@rocketflare/kit-sdk/http'
import { identityFor } from '@rocketflare/kit-sdk/identity'
import { type PublicCtx, publicCtx } from '@rocketflare/kit-sdk/public'
import { tenantUsers, users } from '@rocketflare/kit-sdk/schema-symbols'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import {
  type ReviewerAsk,
  type ReviewerSignIn,
  reviewerAskSchema,
  reviewerSignInSchema,
} from '@rocketflare/shared/reviewer/index'
import { and, eq, ne } from 'drizzle-orm'
import { messagingAgreements } from '../../db/schema'
import { isReviewer, isReviewersPassword } from './account'
import { DEMO_TENANT_ID, makeDemoWorkspace } from './demo'

export const reviewerRouter = createRouter()

reviewerRouter.post('/reviewer', validate('json', reviewerAskSchema), c => {
  const { email } = c.req.valid('json') as ReviewerAsk
  return c.json({ password: isReviewer(publicCtx(c).config, email) })
})

/**
 * The secret may name an address somebody already uses: a password must never open that person's account.
 * One account serves every reviewer, so what the last one agreed to is forgotten and each is asked.
 */
async function readyForReviewer(ctx: PublicCtx, email: string): Promise<void> {
  await asDatabaseOwner(ctx.db, async owner => {
    const [account] = await owner.select().from(users).where(eq(users.email, email))
    if (!account) return
    if (account.blockedSource?.startsWith('account_deletion'))
      throw new ApiError(
        409,
        'This account is still being deleted. Try again in a minute.',
        'account_being_deleted'
      )
    const [elsewhere] = await owner
      .select({ tenantId: tenantUsers.tenantId })
      .from(tenantUsers)
      .where(and(eq(tenantUsers.userId, account.id), ne(tenantUsers.tenantId, DEMO_TENANT_ID)))
      .limit(1)
    if (account.isGlobalAdmin || elsewhere)
      ctx.forbidden('This account cannot sign in with a password', 'reviewer_refused')
    await owner
      .delete(messagingAgreements)
      .where(
        and(
          eq(messagingAgreements.tenantId, DEMO_TENANT_ID),
          eq(messagingAgreements.userId, account.id)
        )
      )
  })
}

reviewerRouter.post(
  '/reviewer/sign-in',
  rateLimit({ name: 'reviewer-sign-in', limit: 10, window: 60 }),
  validate('json', reviewerSignInSchema),
  async c => {
    const ctx = publicCtx(c)
    const input = c.req.valid('json') as ReviewerSignIn
    if (!(await isReviewersPassword(ctx.config, input)))
      throw new ApiError(401, 'That password is not right', 'wrong_password')
    await readyForReviewer(ctx, input.email)
    await asDatabaseOwner(ctx.db, makeDemoWorkspace)
    const answer = await identityFor(c, MESSAGING_ID).signIn({
      subject: `reviewer|${input.email}`,
      email: input.email,
      emailVerified: true,
      linkByEmail: true,
      name: 'App reviewer',
      tenantId: DEMO_TENANT_ID,
      role: 'member',
      redirectTo: input.redirectTo,
    })
    // The page asked with fetch, so it is told where to go. A refusal goes to the sign-in page, which says why.
    const location = answer.headers.get('Location') ?? '/'
    c.header('Location', undefined)
    return c.json({ location })
  }
)
