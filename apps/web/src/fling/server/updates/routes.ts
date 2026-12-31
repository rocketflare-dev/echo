/** `/api/fling/sites/:name/updates`: the contract is `@rocketflare/shared/fling`. */
import { createRouter, type RequestCtx, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type AddFlingUpdates,
  addFlingUpdatesSchema,
  flingNameSchema,
} from '@rocketflare/shared/fling/index'
import { addFlingUpdates, flingUpdates, removeFlingUpdates } from './service'

export const updatesRouter = createRouter()

function named(ctx: RequestCtx, value: string | undefined): string {
  const name = flingNameSchema.safeParse(value)
  if (!name.success) ctx.notFound('You can’t open this fling')
  return name.data
}

updatesRouter.get('/sites/:name/updates', async c => {
  const ctx = requestCtx(c)
  return c.json(await flingUpdates(ctx, named(ctx, c.req.param('name'))))
})

updatesRouter.post('/sites/:name/updates', validate('json', addFlingUpdatesSchema), async c => {
  const ctx = requestCtx(c)
  const name = named(ctx, c.req.param('name'))
  return c.json(await addFlingUpdates(ctx, name, ctx.valid<AddFlingUpdates>('json')), 201)
})

updatesRouter.delete('/sites/:name/updates/:appId', async c => {
  const ctx = requestCtx(c)
  const name = named(ctx, c.req.param('name'))
  return c.json(await removeFlingUpdates(ctx, name, ctx.uuid('appId')))
})
