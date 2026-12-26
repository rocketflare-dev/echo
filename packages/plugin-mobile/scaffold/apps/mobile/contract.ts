/**
 * What this app's own native screens say to its server: every route of yours they call, and every live
 * event of yours they read. An installed app stays on a phone for months, so a test keeps a change to
 * the server from breaking it. The web screens and the plugin's own routes do not belong here.
 *
 * After adding one, raise `api` in `identity.ts` by a minor and record it, from the root of the app:
 * `pnpm exec tsx packages/plugin-mobile/scripts/record-shapes.ts --app`
 *
 * Tests and that command load this file. It must reach no phone library.
 */
import type { AppContract } from '@rocketflare/plugin-mobile/testing'

export const contract: AppContract = {
  /** Contracts made with `defineRoute`: `{ route: listOrdersRoute }`. Screens call them with `api.call`. */
  routes: [],
  /** By `entity`: `'orders:list': orderHintSchema`. */
  events: {},
}
