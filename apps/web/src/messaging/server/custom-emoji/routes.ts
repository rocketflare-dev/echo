/** `/api/messaging`, the workspace's own emoji: the paths in `@rocketflare/shared/custom-emoji/index`. */
import {
  createRouter,
  RATE_LIMITS_PER_MINUTE,
  rateLimit,
  requestCtx,
  validate,
} from '@rocketflare/kit-sdk/http'
import {
  type AddEmoji,
  addEmojiSchema,
  type SlackImport,
  type SlackList,
  slackImportSchema,
  slackListSchema,
} from '@rocketflare/shared/custom-emoji/index'
import {
  addEmoji,
  importSlackEmoji,
  listEmoji,
  listSlackEmoji,
  openEmojiPicture,
  removeEmoji,
} from './service'

export const customEmojiRouter = createRouter()

// A thousand emoji are fifty requests in a row.
const adding = (name: string) =>
  rateLimit({ name, limit: RATE_LIMITS_PER_MINUTE.relaxed, window: 60 })

customEmojiRouter.get('/emoji', async c => c.json(await listEmoji(requestCtx(c))))

customEmojiRouter.get('/emoji/:id/picture', async c => {
  const { body, contentType } = await openEmojiPicture(requestCtx(c))
  return c.body(body, 200, {
    'Content-Type': contentType,
    'Content-Disposition': 'inline',
    'X-Content-Type-Options': 'nosniff',
    // An id is never reused.
    'Cache-Control': 'private, max-age=31536000, immutable',
  })
})

customEmojiRouter.post('/emoji', adding('emoji-add'), validate('json', addEmojiSchema), async c => {
  const ctx = requestCtx(c)
  return c.json(await addEmoji(ctx, ctx.valid<AddEmoji>('json')))
})

customEmojiRouter.delete('/emoji/:id', async c => {
  await removeEmoji(requestCtx(c))
  return c.body(null, 204)
})

customEmojiRouter.post(
  '/emoji/slack/list',
  rateLimit({ name: 'emoji-slack-list', limit: RATE_LIMITS_PER_MINUTE.low, window: 60 }),
  validate('json', slackListSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await listSlackEmoji(ctx, ctx.valid<SlackList>('json')))
  }
)

customEmojiRouter.post(
  '/emoji/slack/import',
  adding('emoji-slack-import'),
  validate('json', slackImportSchema),
  async c => {
    const ctx = requestCtx(c)
    return c.json(await importSlackEmoji(ctx, ctx.valid<SlackImport>('json')))
  }
)
