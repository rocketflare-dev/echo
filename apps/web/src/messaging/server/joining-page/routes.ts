/** `/api/messaging`, signed in: a community channel's page (`@rocketflare/shared/joining-page`). */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type JoinCommunity, joinCommunitySchema } from '@rocketflare/shared/joining-page/index'
import { joinFromPage, pageStanding } from './service'

export const joiningPageMemberRouter = createRouter()

joiningPageMemberRouter.get('/community/:slug', async c => {
  const ctx = requestCtx(c)
  return c.json(await pageStanding(ctx, c.req.param('slug')))
})

joiningPageMemberRouter.post(
  '/community/:slug/join',
  validate('json', joinCommunitySchema),
  async c => {
    const ctx = requestCtx(c)
    const input = ctx.valid<JoinCommunity>('json')
    return c.json(await joinFromPage(ctx, c.req.param('slug'), input))
  }
)
