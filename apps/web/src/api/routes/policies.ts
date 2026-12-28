/**
 * `GET /api/policies`: where the policies of whoever runs this copy are (`@rocketflare/shared/policies`).
 * Public, since the sign-in page and the app stores link to them; read from the settings alone.
 */
import { createRouter } from '@rocketflare/kit-core/http/router'
import { type Policies, policiesConfigShape } from '@rocketflare/shared/policies/index'
import { z } from 'zod'

const settings = z.object(policiesConfigShape)

export const policiesRouter = createRouter()

policiesRouter.get('/policies', c => {
  const read = settings.parse(c.get('config'))
  const body: Policies = {
    privacyUrl: read.PRIVACY_POLICY_URL ?? null,
    termsUrl: read.TERMS_URL ?? null,
    deleteAccountUrl: read.DELETE_ACCOUNT_URL ?? null,
  }
  return c.json(body)
})
