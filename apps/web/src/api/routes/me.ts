/**
 * `/api/me`: the signed-in user's profile and per-tenant preferences. Profile belongs to the
 * PERSON (`users`), preferences to the person-in-this-tenant (`tenant_user_settings`).
 *
 * Thin: each handler is one `services/profile.ts` call with the caller's `auth`; every query names
 * the caller, never an id from the request.
 */
import {
  updateProfileRequestSchema,
  updateTenantUserSettingsRequestSchema,
} from '@rocketflare/kit-contracts/identity/user-settings'
import { platformOf } from '@rocketflare/kit-core/http/middleware/platform'
import { unitsOf } from '@rocketflare/kit-core/http/middleware/units'
import { withAuth, withAuthAndDb } from '@rocketflare/kit-core/http/route-helpers'
import { createRouter } from '@rocketflare/kit-core/http/router'
import { validate } from '@rocketflare/kit-core/http/validate'
import {
  deleteOwnAvatars,
  previewOwnDeletion,
  requestOwnDeletion,
} from '@rocketflare/kit-core/identity/delete-own-account'
import {
  getMyPreferences,
  getMyProfile,
  updateMyPreferences,
  updateMyProfile,
} from '@rocketflare/kit-core/identity/profile'
import { cookieJar } from '@rocketflare/kit-core/identity/sessions/cookies'
import {
  type AccountDeletion,
  DELETE_ACCOUNT_JOB,
  deleteAccountSchema,
} from '@rocketflare/shared/delete-account/index'

export const meRouter = createRouter()

meRouter.get('/', async c => {
  const { db, auth } = withAuth(c)
  return c.json(await getMyProfile({ db, auth }))
})

meRouter.patch('/', validate('json', updateProfileRequestSchema), async c => {
  const { db, auth } = withAuth(c)
  const patch = c.req.valid('json')
  // The files first: should one fail, the picture is still there to remove again.
  if (patch.avatarUrl === null)
    await deleteOwnAvatars({ db, platform: platformOf(c) }, auth.user.id)
  return c.json(await updateMyProfile({ db, auth }, patch))
})

/** What deleting the account would do. With no workspace chosen too, as the request below. */
meRouter.get('/deletion', async c => {
  const { db, cfg, auth } = withAuth(c)
  return c.json((await previewOwnDeletion({ db, config: cfg, auth })) satisfies AccountDeletion)
})

/** The person's own account and nobody else's: signed out at once, and a job does the rest. */
meRouter.delete('/', validate('json', deleteAccountSchema), async c => {
  const { db, cfg, auth, logger, realtime } = withAuth(c)
  const { deleteMessages } = c.req.valid('json')
  await requestOwnDeletion(
    { db, config: cfg, auth, logger, realtime, units: unitsOf(c), platform: platformOf(c) },
    cookieJar(c),
    {
      deleteMessages,
      job: { type: DELETE_ACCOUNT_JOB, payload: { userId: auth.user.id, deleteMessages } },
    }
  )
  return c.body(null, 202)
})

meRouter.get('/preferences', async c => {
  const { db, tenantId, auth } = withAuthAndDb(c)
  return c.json(await getMyPreferences({ db, tenantId, auth }))
})

meRouter.patch('/preferences', validate('json', updateTenantUserSettingsRequestSchema), async c => {
  const { db, tenantId, auth } = withAuthAndDb(c)
  return c.json(await updateMyPreferences({ db, tenantId, auth }, c.req.valid('json').preferences))
})
