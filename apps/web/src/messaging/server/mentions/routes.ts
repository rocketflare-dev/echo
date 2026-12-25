/** `/api/messaging`, mentions: the path in `@rocketflare/shared/mentions/index`. */
import { createRouter, requestCtx, validate } from '@rocketflare/kit-sdk/http'
import {
  type MentionListQuery,
  mentionListQuerySchema,
  type UnreadMentionsResponse,
} from '@rocketflare/shared/mentions/index'
import { countUnreadMentions, listMentions } from './service'

export const mentionsRouter = createRouter()

mentionsRouter.get('/mentions', validate('query', mentionListQuerySchema), async c => {
  const ctx = requestCtx(c)
  const query = ctx.valid<MentionListQuery>('query')
  const { items, total, unreadCount } = await listMentions(ctx, query)
  return c.json({ ...ctx.page(items, total, query), unreadCount })
})

mentionsRouter.get('/mentions/unread', async c =>
  c.json({ unreadCount: await countUnreadMentions(requestCtx(c)) } satisfies UnreadMentionsResponse)
)
