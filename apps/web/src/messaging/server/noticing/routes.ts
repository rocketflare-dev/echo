/** `/api/messaging`, what Echo notices: the paths in `@rocketflare/shared/signals-reading/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type SetOwnNoticing,
  type SetWorkspaceNoticing,
  setOwnNoticingSchema,
  setWorkspaceNoticingSchema,
} from '@rocketflare/shared/signals-reading/index'
import { getNoticing, setOwnNoticing, setWorkspaceNoticing } from './switches'

export const noticingRouter = createRouter()

noticingRouter.get('/noticing', async c => c.json(await getNoticing(requestCtx(c))))

noticingRouter.put('/noticing/workspace', validate('json', setWorkspaceNoticingSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await setWorkspaceNoticing(ctx, ctx.valid<SetWorkspaceNoticing>('json')))
})

noticingRouter.put('/noticing/mine', validate('json', setOwnNoticingSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await setOwnNoticing(ctx, ctx.valid<SetOwnNoticing>('json')))
})
