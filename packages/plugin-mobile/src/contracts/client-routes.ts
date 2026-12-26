/**
 * Every route a native screen calls. Add one here when a screen starts calling it: from then on its
 * shapes are recorded in `client-api.shapes.json`, and changing them needs a new client API version.
 */
import { kitCustomPayloadSchema } from '@rocketflare/kit-contracts/ai/agui'
import { getAgentRunRoute, resolveInterruptRoute } from '@rocketflare/kit-contracts/routes/agents'
import { redeemNativeSignInRoute } from '@rocketflare/kit-contracts/routes/auth'
import {
  createConversationRoute,
  deleteConversationRoute,
  getConversationRoute,
  listConversationsRoute,
  sendMessageRoute,
} from '@rocketflare/kit-contracts/routes/chat'
import type { AnyRouteContract } from '@rocketflare/kit-contracts/routes/contract'
import {
  listNotificationsRoute,
  markNotificationsReadRoute,
  unreadCountRoute,
} from '@rocketflare/kit-contracts/routes/notifications'
import {
  getSessionRoute,
  logoutRoute,
  selectTenantRoute,
} from '@rocketflare/kit-contracts/routes/session'
import type { z } from 'zod'
import { compatRoute } from './index'
import { previewStatusRoute, redeemPreviewRoute } from './preview'

export interface ClientRoute {
  route: AnyRouteContract
  /** What a stream's CUSTOM events carry, by name: the route's own schema leaves the value open. */
  events?: Readonly<Record<string, z.ZodType>>
}

export const CLIENT_ROUTES: readonly ClientRoute[] = [
  { route: compatRoute },
  // The Preview app's, whose copy on a phone may be older than the project it opens.
  { route: previewStatusRoute },
  { route: redeemPreviewRoute },
  { route: redeemNativeSignInRoute },
  { route: getSessionRoute },
  { route: selectTenantRoute },
  { route: logoutRoute },
  { route: listNotificationsRoute },
  { route: unreadCountRoute },
  { route: markNotificationsReadRoute },
  { route: getAgentRunRoute },
  { route: resolveInterruptRoute },
  { route: listConversationsRoute },
  { route: createConversationRoute },
  { route: getConversationRoute },
  { route: deleteConversationRoute },
  { route: sendMessageRoute, events: kitCustomPayloadSchema },
]
