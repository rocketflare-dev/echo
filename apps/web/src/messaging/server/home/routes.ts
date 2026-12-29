/** `/api/messaging`, a person’s Home: the paths in `@rocketflare/shared/home/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type SettleItem, settleItemSchema } from '@rocketflare/shared/home/index'
import { home, settle } from './service'

export const homeRouter = createRouter()

homeRouter.get('/home', async c => c.json(await home(requestCtx(c))))

homeRouter.put('/home/items', validate('json', settleItemSchema), async c => {
  const ctx = requestCtx(c)
  await settle(ctx, ctx.valid<SettleItem>('json'))
  return c.body(null, 204)
})
