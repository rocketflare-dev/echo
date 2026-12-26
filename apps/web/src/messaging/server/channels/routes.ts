/** `/api/messaging`, the channels half: the paths in `@rocketflare/shared/channels/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import { type UpdateChannel, updateChannelSchema } from '@rocketflare/shared/channel-settings/index'
import {
  type AddChannelMembers,
  addChannelMembersSchema,
  type BrowseChannelsQuery,
  browseChannelsQuerySchema,
  type CreateChannel,
  createChannelSchema,
  type PeopleQuery,
  peopleQuerySchema,
  type StartDirectMessage,
  startDirectMessageSchema,
} from '@rocketflare/shared/channels/index'
import { clearEchoConversation } from '../echo/clear'
import { openPicture, removePicture } from './picture'
import {
  addMembers,
  browseChannels,
  createChannel,
  getChannel,
  joinChannel,
  leaveChannel,
  listChannels,
  listMembers,
  listPeople,
  openEchoConversation,
  removeMember,
  startDirectMessage,
} from './service'
import { getSettings, updateChannel } from './settings'

export const channelsRouter = createRouter()

channelsRouter.get('/channels', async c => {
  const ctx = requestCtx(c)
  return c.json({ items: await listChannels(ctx) })
})

// Before `/channels/:id`, which would otherwise take `browse` for an id.
channelsRouter.get('/channels/browse', validate('query', browseChannelsQuerySchema), async c => {
  const ctx = requestCtx(c)
  const query = ctx.valid<BrowseChannelsQuery>('query')
  const { items, total } = await browseChannels(ctx, query)
  return c.json(ctx.page(items, total, query))
})

channelsRouter.post('/channels', validate('json', createChannelSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await createChannel(ctx, ctx.valid<CreateChannel>('json')), 201)
})

channelsRouter.get('/channels/:id', async c => {
  const ctx = requestCtx(c)
  return c.json(await getChannel(ctx, ctx.uuid('id')))
})

channelsRouter.patch('/channels/:id', validate('json', updateChannelSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await updateChannel(ctx, ctx.uuid('id'), ctx.valid<UpdateChannel>('json')))
})

channelsRouter.get('/channels/:id/settings', async c => {
  const ctx = requestCtx(c)
  return c.json(await getSettings(ctx, ctx.uuid('id')))
})

channelsRouter.get('/channels/:id/picture', async c => {
  const ctx = requestCtx(c)
  const { body, etag, contentType } = await openPicture(ctx, ctx.uuid('id'))
  // Each picture has its own address, so it is not asked for again on every page.
  const headers = { 'Cache-Control': 'private, max-age=3600', ETag: etag }
  if (c.req.header('If-None-Match') === etag) {
    if (body instanceof ReadableStream) await body.cancel().catch(() => {})
    return c.body(null, 304, headers)
  }
  return c.body(body, 200, {
    ...headers,
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
  })
})

channelsRouter.delete('/channels/:id/picture', async c => {
  const ctx = requestCtx(c)
  await removePicture(ctx, ctx.uuid('id'))
  return c.body(null, 204)
})

channelsRouter.get('/channels/:id/members', async c => {
  const ctx = requestCtx(c)
  return c.json({ items: await listMembers(ctx, ctx.uuid('id')) })
})

channelsRouter.post('/channels/:id/members', validate('json', addChannelMembersSchema), async c => {
  const ctx = requestCtx(c)
  const input = ctx.valid<AddChannelMembers>('json')
  return c.json({ items: await addMembers(ctx, ctx.uuid('id'), input) })
})

channelsRouter.delete('/channels/:id/members/:userId', async c => {
  const ctx = requestCtx(c)
  await removeMember(ctx, ctx.uuid('id'), ctx.uuid('userId'))
  return c.body(null, 204)
})

channelsRouter.post('/channels/:id/join', async c => {
  const ctx = requestCtx(c)
  return c.json(await joinChannel(ctx, ctx.uuid('id')))
})

channelsRouter.post('/channels/:id/leave', async c => {
  const ctx = requestCtx(c)
  await leaveChannel(ctx, ctx.uuid('id'))
  return c.body(null, 204)
})

channelsRouter.post('/direct-messages', validate('json', startDirectMessageSchema), async c => {
  const ctx = requestCtx(c)
  const input = ctx.valid<StartDirectMessage>('json')
  const { channel, created } = await startDirectMessage(ctx, input)
  return c.json(channel, created ? 201 : 200)
})

channelsRouter.post('/direct-messages/echo', async c => {
  const ctx = requestCtx(c)
  const { channel, created } = await openEchoConversation(ctx)
  return c.json(channel, created ? 201 : 200)
})

channelsRouter.post('/direct-messages/echo/clear', async c => {
  const ctx = requestCtx(c)
  await clearEchoConversation(ctx)
  return c.body(null, 204)
})

channelsRouter.get('/people', validate('query', peopleQuerySchema), async c => {
  const ctx = requestCtx(c)
  return c.json({ items: await listPeople(ctx, ctx.valid<PeopleQuery>('query')) })
})
