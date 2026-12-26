/** Everything the client API version covers: the routes, and what pages and the phone app say to each other. */
import { realtimeEventSchema } from '@rocketflare/kit-contracts/registry/realtime'
import { z } from 'zod'
import { bridgeAnswerSchema, bridgeCalls, bridgeRequestSchema } from '../contracts/bridge'
import { CLIENT_ROUTES } from '../contracts/client-routes'
import { liveShape } from './app-contract'
import { type RouteShape, shapeOf, shapesOf } from './shapes'

/**
 * A page comes from the server, so for an old phone a call is something it READS (`response`), and
 * its answer something it SENDS (`body`).
 */
const bridgeShape = (name: string, reads: z.ZodType, sends: z.ZodType | null): RouteShape => ({
  method: 'BRIDGE',
  path: name,
  auth: 'page',
  encoding: 'json',
  answer: 'json',
  query: null,
  body: sends && shapeOf(sends),
  response: shapeOf(reads),
  events: {},
})

export const clientShapes = (): Record<string, RouteShape> => ({
  ...shapesOf(CLIENT_ROUTES),
  // An event of a type the app does not know makes it ask again, so a new type breaks nothing.
  'live.event': liveShape('event', realtimeEventSchema.extend({ type: z.string() })),
  'bridge.message': bridgeShape('message', bridgeRequestSchema, bridgeAnswerSchema),
  ...Object.fromEntries(
    Object.entries(bridgeCalls).map(([name, { args, value }]) => [
      `bridge.${name}`,
      bridgeShape(name, args, value),
    ])
  ),
})
