/** `/api/messaging`, notifications: the paths in `@rocketflare/shared/notifications/index`. */
import { createRouter, rateLimit, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type RecentNotificationsQuery,
  type RegisterDevice,
  type RemoveDevice,
  recentNotificationsQuerySchema,
  registerDeviceSchema,
  removeDeviceSchema,
  type SetChannelNotify,
  setChannelNotifySchema,
  type TestDevice,
  testDeviceSchema,
  type UpdateNotificationSettings,
  updateNotificationSettingsSchema,
} from '@rocketflare/shared/notifications/index'
import { recentNotifications } from './recent'
import {
  readSettings,
  registerDevice,
  removeDevice,
  setChannelNotify,
  testDevice,
  updateSettings,
} from './service'

export const notificationsRouter = createRouter()

notificationsRouter.get('/notifications/settings', async c =>
  c.json(await readSettings(requestCtx(c)))
)

notificationsRouter.put(
  '/notifications/settings',
  validate('json', updateNotificationSettingsSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await updateSettings(ctx, ctx.valid<UpdateNotificationSettings>('json')))
  }
)

notificationsRouter.get(
  '/notifications/recent',
  validate('query', recentNotificationsQuerySchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await recentNotifications(ctx, ctx.valid<RecentNotificationsQuery>('query')))
  }
)

notificationsRouter.put(
  '/channels/:id/notify',
  validate('json', setChannelNotifySchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await setChannelNotify(ctx, ctx.valid<SetChannelNotify>('json').level))
  }
)

notificationsRouter.post(
  '/notifications/devices',
  validate('json', registerDeviceSchema),
  async c => {
    const ctx = requestCtx(c)
    await registerDevice(ctx, ctx.valid<RegisterDevice>('json'))
    return c.body(null, 204)
  }
)

notificationsRouter.post(
  '/notifications/devices/remove',
  validate('json', removeDeviceSchema),
  async c => {
    const ctx = requestCtx(c)
    await removeDevice(ctx, ctx.valid<RemoveDevice>('json'))
    return c.body(null, 204)
  }
)

notificationsRouter.post(
  '/notifications/test',
  rateLimit({ name: 'push-test', limit: 10, window: 60 }),
  validate('json', testDeviceSchema),
  async c => {
    const ctx = requestCtx(c)
    await testDevice(ctx, ctx.valid<TestDevice>('json'))
    return c.body(null, 202)
  }
)
