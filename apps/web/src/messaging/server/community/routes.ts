/** `/api/messaging`, the community channels: the paths in `@rocketflare/shared/community/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type AllowFiles,
  allowFilesSchema,
  type UpdateCommunity,
  updateCommunitySchema,
} from '@rocketflare/shared/community/index'
import {
  allowFiles,
  getCommunity,
  letBackIn,
  listCommunityPeople,
  updateCommunity,
} from './service'

export const communityRouter = createRouter()

communityRouter.get('/channels/:id/community', async c => c.json(await getCommunity(requestCtx(c))))

communityRouter.patch(
  '/channels/:id/community',
  validate('json', updateCommunitySchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await updateCommunity(ctx, ctx.valid<UpdateCommunity>('json')))
  }
)

communityRouter.get('/channels/:id/community/people', async c =>
  c.json(await listCommunityPeople(requestCtx(c)))
)

communityRouter.put(
  '/channels/:id/community/people/:userId/files',
  validate('json', allowFilesSchema),
  async c => {
    const ctx = requestCtx(c)
    await allowFiles(ctx, ctx.valid<AllowFiles>('json'))
    return c.body(null, 204)
  }
)

communityRouter.delete('/channels/:id/community/removed/:userId', async c => {
  await letBackIn(requestCtx(c))
  return c.body(null, 204)
})
