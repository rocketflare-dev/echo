/** What holds a guest in a community channel back. A member of the workspace is held by none of it. */
import { ApiError } from '@rocketflare/kit-sdk/errors'
import type { PersonCtx } from '@rocketflare/kit-sdk/http'
import {
  COMMUNITY_FILES_NOT_ALLOWED,
  COMMUNITY_MESSAGES_A_MINUTE,
} from '@rocketflare/shared/community/index'
import type { MessagingChannelRow, MessagingMemberRow } from '../../db/schema'
import { isGuest } from '../guests/rules'

export function requireMayUpload(
  ctx: PersonCtx,
  channel: Pick<MessagingChannelRow, 'isCommunity'>,
  membership: Pick<MessagingMemberRow, 'mayUpload'> | undefined
): void {
  if (channel.isCommunity && isGuest(ctx) && !membership?.mayUpload)
    ctx.forbidden('A member of this channel has to allow your files', COMMUNITY_FILES_NOT_ALLOWED)
}

/**
 * 429 past a minute's worth, for all their community channels together. `what`: new messages are counted apart
 * from edits and reactions, so a few reactions do not stop anyone speaking. Before the channel is locked, as the
 * limiter may be slow.
 */
export async function limitGuest(
  ctx: PersonCtx,
  channel: Pick<MessagingChannelRow, 'isCommunity'>,
  what: 'send' | 'change'
): Promise<void> {
  if (!channel.isCommunity || !isGuest(ctx)) return
  const decision = await ctx.platform.rateLimiter?.check(
    `rl:community-${what}:${ctx.tenantId}:${ctx.userId}`,
    { max: COMMUNITY_MESSAGES_A_MINUTE, windowSeconds: 60 }
  )
  if (decision && !decision.allowed)
    throw new ApiError(429, 'Too many messages, please try again in a minute', 'rate_limited', {
      retryAfterSeconds: decision.retryAfterSeconds,
    })
}
