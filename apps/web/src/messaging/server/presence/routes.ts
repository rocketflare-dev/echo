/** `/api/messaging`, the presence half: the paths in `@rocketflare/shared/presence/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type SetHidden,
  setHiddenSchema,
  setStatusSchema,
} from '@rocketflare/shared/presence/index'
import type { z } from 'zod'
import { getPresence, sayActive, setHidden, setStatus } from './service'

export const presenceRouter = createRouter()

presenceRouter.get('/presence', async c => c.json(await getPresence(requestCtx(c))))

presenceRouter.post('/presence/active', async c => {
  await sayActive(requestCtx(c))
  return c.body(null, 204)
})

presenceRouter.put('/presence/hidden', validate('json', setHiddenSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await setHidden(ctx, ctx.valid<SetHidden>('json')))
})

presenceRouter.put('/presence/status', validate('json', setStatusSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await setStatus(ctx, ctx.valid<z.output<typeof setStatusSchema>>('json')))
})
