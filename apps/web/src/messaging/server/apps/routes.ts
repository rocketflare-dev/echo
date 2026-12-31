/** `/api/messaging`, the workspace's apps: the paths in `@rocketflare/shared/apps/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type CreateApp,
  createAppSchema,
  type NewKey,
  newKeySchema,
  type UpdateApp,
  updateAppSchema,
} from '@rocketflare/shared/apps/index'
import {
  addToChannel,
  channelApps,
  createApp,
  listApps,
  openAppPicture,
  removeFromChannel,
  replaceKey,
  revokeApp,
  updateApp,
} from './service'

export const appsRouter = createRouter()

appsRouter.get('/apps', async c => c.json(await listApps(requestCtx(c))))

appsRouter.get('/channels/:id/apps', async c => {
  const ctx = requestCtx(c)
  return c.json(await channelApps(ctx, ctx.uuid('id')))
})

appsRouter.post('/apps', validate('json', createAppSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await createApp(ctx, ctx.valid<CreateApp>('json')), 201)
})

appsRouter.patch('/apps/:id', validate('json', updateAppSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await updateApp(ctx, ctx.valid<UpdateApp>('json')))
})

appsRouter.post('/apps/:id/key', validate('json', newKeySchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await replaceKey(ctx, ctx.valid<NewKey>('json')))
})

appsRouter.put('/apps/:id/channels/:channelId', async c => {
  const ctx = requestCtx(c)
  return c.json(await addToChannel(ctx, ctx.uuid('channelId')))
})

appsRouter.delete('/apps/:id/channels/:channelId', async c => {
  const ctx = requestCtx(c)
  await removeFromChannel(ctx, ctx.uuid('channelId'))
  return c.body(null, 204)
})

appsRouter.delete('/apps/:id', async c => {
  const ctx = requestCtx(c)
  await revokeApp(ctx, ctx.uuid('id'))
  return c.body(null, 204)
})

appsRouter.get('/apps/:id/picture', async c => {
  const { body, contentType } = await openAppPicture(requestCtx(c))
  return c.body(body, 200, {
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    // Another picture has another address.
    'Cache-Control': 'private, max-age=31536000, immutable',
  })
})
