/** `/api/messaging`, notifications: the paths in `@rocketflare/shared/notifications/index`. */
import { createRouter, rateLimit, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type RegisterPhone,
  type RemovePhone,
  registerPhoneSchema,
  removePhoneSchema,
  type TestPhone,
  testPhoneSchema,
} from '@rocketflare/shared/android-push/index'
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
  phonePush,
  readSettings,
  registerDevice,
  registerPhone,
  removeDevice,
  removePhone,
  setChannelNotify,
  testDevice,
  testPhone,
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

/** The Android app's own, in `@rocketflare/shared/android-push/index`. */
notificationsRouter.get('/notifications/phones', async c => c.json(await phonePush(requestCtx(c))))

notificationsRouter.post(
  '/notifications/phones',
  validate('json', registerPhoneSchema),
  async c => {
    const ctx = requestCtx(c)
    await registerPhone(ctx, ctx.valid<RegisterPhone>('json'))
    return c.body(null, 204)
  }
)

notificationsRouter.post(
  '/notifications/phones/remove',
  validate('json', removePhoneSchema),
  async c => {
    const ctx = requestCtx(c)
    await removePhone(ctx, ctx.valid<RemovePhone>('json'))
    return c.body(null, 204)
  }
)

notificationsRouter.post(
  '/notifications/phones/test',
  rateLimit({ name: 'push-test', limit: 10, window: 60 }),
  validate('json', testPhoneSchema),
  async c => {
    const ctx = requestCtx(c)
    await testPhone(ctx, ctx.valid<TestPhone>('json'))
    return c.body(null, 202)
  }
)
