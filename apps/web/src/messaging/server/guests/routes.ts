/** `/api/messaging`, guests: the paths in `@rocketflare/shared/guests/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type InviteGuest, inviteGuestSchema } from '@rocketflare/shared/guests/index'
import {
  inviteGuest,
  listGuestInvitations,
  resendGuestInvitation,
  withdrawGuestInvitation,
} from './service'

export const guestsRouter = createRouter()

const PATH = '/channels/:id/guests'

guestsRouter.get(PATH, async c => {
  const ctx = requestCtx(c)
  return c.json({ items: await listGuestInvitations(ctx, ctx.uuid('id')) })
})

guestsRouter.post(PATH, validate('json', inviteGuestSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await inviteGuest(ctx, ctx.uuid('id'), ctx.valid<InviteGuest>('json')), 201)
})

guestsRouter.post(`${PATH}/:inviteId/resend`, async c => {
  const ctx = requestCtx(c)
  await resendGuestInvitation(ctx, ctx.uuid('id'), ctx.uuid('inviteId'))
  return c.body(null, 204)
})

guestsRouter.delete(`${PATH}/:inviteId`, async c => {
  const ctx = requestCtx(c)
  await withdrawGuestInvitation(ctx, ctx.uuid('id'), ctx.uuid('inviteId'))
  return c.body(null, 204)
})
