/** Someone is writing: told to the others in the channel, and kept nowhere (`@rocketflare/shared/typing/index`). */
import type { RequestCtx } from '@rocketflare/kit-sdk/http'
import type { Typing } from '@rocketflare/shared/typing/index'
import { joinedChannel } from './access'
import { refuseClosedDirectMessage } from './blocking/rules'
import { nudgeTyping } from './nudges'

export async function sayTyping(ctx: RequestCtx, { rootId }: Typing): Promise<void> {
  const { channel } = await joinedChannel(ctx, ctx.uuid('id'))
  await refuseClosedDirectMessage(ctx.db, ctx, channel)
  ctx.defer(() => nudgeTyping(ctx, { channelId: channel.id, rootId }, channel.kind))
}
